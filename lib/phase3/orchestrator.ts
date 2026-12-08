// ===========================================================================
// MediMatch 阶段1 后端迁移：核心报告链路编排器（orchestrator）
// ===========================================================================
//
// 职责：把「upload → analyze → status → reports」这条核心链路从 Railway 代理
// 改为本地 TS 逻辑，用进程内内存存储跑通单实例版本。
//
// 链路（对齐后端 AIPipeline._execute 的数据流）：
//   病历文本 --recognize--> MedicalAnalysis --timeline--> TimelineEvent[]
//     --match--> DoctorMatchResult --report--> ReportData(v3)
//     --render--> HTML 单文件
//
// 与后端（api/main.py）的响应契约逐字段对齐，前端静态 HTML（index_*.html）
// 的调用路径与响应结构保持不变。
//
// ---------------------------------------------------------------------------
// 存储策略（重要）
// ---------------------------------------------------------------------------
// 阶段1 用进程内 Map（挂 globalThis 以保证 next dev 多路由/HMR 下仍为同一实例）。
// Vercel serverless 多实例无状态问题留到阶段2+ 用 Upstash Redis 解决；届时把本
// 文件里的 store 换成 Redis 适配层即可，对外函数签名不变。
// ---------------------------------------------------------------------------

import { randomUUID } from "node:crypto";
import { inflateSync } from "node:zlib";
import { waitUntil } from "@vercel/functions";

import { recognizeMedicalText } from "./recognize";
import { buildTimeline } from "./timeline";
import { matchDoctors, isSpecialtyConsistent } from "./match-doctors";
import { generateReportV3, buildFallbackReportV3 } from "./report";
import { renderReportHtml } from "./render-report";
import { normalizeLanguage, DEFAULT_LANGUAGE } from "./i18n";
import type {
  MedicalAnalysis,
  MedicalSummary,
  RecommendedSpecialty,
  TimelineEvent,
  MatchedDoctor,
  DoctorMatchResult,
} from "./types";
import type { ReportData, ReportV3AuditReceipt, EvidenceQuery } from "./report-data";
import {
  PersistentMap,
  commitDurable,
  identityCodec,
  resolveStoreConfig,
  type DurableOperation,
  type JsonCodec,
} from "./upstash-store";

// ---------------------------------------------------------------------------
// 常量（对齐后端 main.py）
// ---------------------------------------------------------------------------
export const SESSION_COOKIE_NAME = "smed_session";
const SESSION_TTL_SECONDS = 7 * 24 * 3600; // 后端 SESSION_TTL_SECONDS
const REPORT_TTL_SECONDS = 30 * 24 * 3600; // 后端 REPORT_TTL_SECONDS（30 天）
const MAX_FILES_PER_BATCH = 20;
const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20MB（阶段1 内存存储，限制不宜过大）
const ALLOWED_EXTENSIONS = [
  ".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif",
  ".tif", ".tiff", ".heic", ".heif", ".pdf", ".zip",
];

export const CODE_VERSION = "v3_ts_stage1";

/** 会话 Cookie 选项（供 route 层设置 HttpOnly 同源 Cookie）。 */
export interface SessionCookieOptions {
  httpOnly: boolean;
  sameSite: "lax";
  path: string;
  maxAge: number;
  secure: boolean;
}

export function sessionCookieOptions(secure: boolean): SessionCookieOptions {
  return {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
    secure,
  };
}

// ---------------------------------------------------------------------------
// 内存存储结构
// ---------------------------------------------------------------------------
export type TaskStatus =
  | "queued"
  | "processing"
  | "completed"
  | "failed"
  | "pending_payment";

export interface StoredUpload {
  file_id: string;
  filename: string;
  content_type: string;
  size: number;
  status: "uploaded" | "analyzing" | "pending_payment";
  bytes: Uint8Array;
  created_at: number;
  // 支付/多患者归属（对齐后端 UploadedRecord.analysis_task_id / multi_group_id）。
  analysis_task_id?: string | null;
  multi_group_id?: string | null;
}

export interface AnalysisChainResult {
  status: "success";
  medical_summary: MedicalSummary;
  timeline: TimelineEvent[];
  recommended_specialty: RecommendedSpecialty;
  matched_doctors: MatchedDoctor[];
  report_v3: ReportData;
  report_v3_audit: ReportV3AuditReceipt;
  evidence_query: EvidenceQuery;
  rendered_html: string;
  emergency_message: string | null;
  safety_notes: string[];
}

export interface TaskRecord {
  task_id: string;
  report_id: string; // 反向索引：task -> report
  file_ids: string[];
  created_at: number;
  updated_at: number;
  email: string | null;
  chief_complaint: string;
  language: "zh" | "en";
  status: TaskStatus;
  current_step: string;
  progress: number;
  error: string | null;
  error_status: number;
  preview: Record<string, unknown> | null;
  result: AnalysisChainResult | null;
  // 多患者分组元数据（单患者任务保持默认空）。
  fingerprint?: string | null;
  group_id?: string | null;
  patient_id?: string | null;
  patient_name?: string | null;
  patient_mrn?: string | null;
  source_page_numbers?: number[];
  prior_task_id?: string | null;
}

export interface ReportRecord {
  report_id: string;
  task_id: string;
  file_ids: string[];
  access_code: string; // 明文（仅创建时返回一次）
  // 阶段1 内存版直接存 access_code 明文，领取时用 access_code_consumed 标记一次性消费。
  // 后续上 Redis（阶段2+）时再补 verify_secret 的盐哈希（salt + pbkdf2），此处不实现。
  access_code_consumed: boolean;
  created_at: number;
  expires_at: number;
  paid_order_id: string | null;
  paid_at: number | null;
  // 邮箱登录找回报告的归属追踪（阶段2 认证接入）。
  owner_user_id?: string | null;
  pending_email?: string | null;
}

export interface SessionRecord {
  token: string;
  report_ids: string[];
  created_at: number;
  user_id?: string | null;
  email?: string | null;
}

/** 多患者分组的持久元数据；源 PDF 文本永不存于此。 */
export interface MultiPatientGroup {
  group_id: string;
  file_id: string;
  created_at: number; // 毫秒
  updated_at: number;
  expires_at: number;
  owner_session_hash: string | null;
  owner_user_id: string | null;
  status: string; // awaiting_confirmation | processing | pending_payment | completed | partial_failure | failed
  file_ids: string[];
  patients: Record<string, unknown>[];
  pages: Record<string, unknown>[];
  report_ids: string[];
  chief_complaint: string;
  email: string | null;
  language: string;
  confirmed_at: number | null;
}

/** PayPal 支付订单（对齐后端 PaymentOrder）。时间戳单位为毫秒。 */
export interface PaymentOrder {
  order_id: string;
  report_id: string;
  task_id: string;
  file_id: string;
  amount: string;
  currency: string;
  created_at: number;
  expires_at: number;
  status: "created" | "capturing" | "review_required" | "captured";
  capture_started_at: number | null;
  captured_at: number | null;
}

interface Phase3Store {
  uploads: PersistentMap<StoredUpload>;
  tasks: PersistentMap<TaskRecord>;
  reports: PersistentMap<ReportRecord>;
  sessions: PersistentMap<SessionRecord>;
  otps: PersistentMap<import("./auth").EmailOTP>;
  users: PersistentMap<import("./auth").User>;
  groups: PersistentMap<MultiPatientGroup>;
  // 支付订单：内存 + Upstash durable 双写（订单落库 / capture 状态为安全关键写）。
  paymentOrders: PersistentMap<PaymentOrder>;
  // 每报告 capture 互斥锁（对齐后端 _payment_locks，进程内瞬态，不持久化）。
  paymentLocks: Map<string, Promise<unknown>>;
}

/** 上传记录编解码：文件字节（bytes: Uint8Array）不持久化（对齐后端只存 path 元数据、字节存本地临时磁盘）。 */
function uploadCodec(): JsonCodec<StoredUpload> {
  return {
    toJson(item) {
      const record: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(item)) {
        if (k !== "bytes") record[k] = v;
      }
      return record;
    },
    fromJson(data) {
      const record = (data ?? {}) as Record<string, unknown>;
      return {
        ...(record as unknown as Omit<StoredUpload, "bytes">),
        bytes: new Uint8Array(0),
      } as StoredUpload;
    },
  };
}

function hydrateAll(store: Phase3Store): Promise<void> {
  return Promise.all([
    store.uploads.hydrate(),
    store.tasks.hydrate(),
    store.reports.hydrate(),
    store.sessions.hydrate(),
    store.otps.hydrate(),
    store.users.hydrate(),
    store.groups.hydrate(),
    store.paymentOrders.hydrate(),
  ]).then(() => undefined);
}

// 内存 + Upstash Redis 双写存储（未配置 Upstash 时回退为纯进程内 Map）。
// 导出仅供本地自测（chain-selftest）注入已完成的 report/task 用，生产路由不依赖此导出。
export function getStore(): Phase3Store {
  const g = globalThis as unknown as { __medimatch_phase3_store?: Phase3Store };
  if (!g.__medimatch_phase3_store) {
    const { client, prefix } = resolveStoreConfig();
    g.__medimatch_phase3_store = {
      uploads: new PersistentMap("uploads", uploadCodec(), client, prefix),
      tasks: new PersistentMap("tasks", identityCodec<TaskRecord>(), client, prefix),
      reports: new PersistentMap("reports", identityCodec<ReportRecord>(), client, prefix),
      sessions: new PersistentMap("sessions", identityCodec<SessionRecord>(), client, prefix),
      otps: new PersistentMap("otps", identityCodec<import("./auth").EmailOTP>(), client, prefix),
      users: new PersistentMap("users", identityCodec<import("./auth").User>(), client, prefix),
      groups: new PersistentMap("groups", identityCodec<MultiPatientGroup>(), client, prefix),
      paymentOrders: new PersistentMap("paymentOrders", identityCodec<PaymentOrder>(), client, prefix),
      paymentLocks: new Map(),
    };
    // 后台启动水合（失败仅告警，不阻塞请求；路由入口可 await hydrateStore() 保证读命中）。
    void hydrateStore().catch((err) => {
      console.warn("Upstash initial load failed:", err);
    });
  }
  return g.__medimatch_phase3_store;
}

/** 启动水合：serverless 冷启动后从 Upstash 把历史数据读入内存。
 * 幂等：同实例只跑一次（promise 缓存）；失败清标志允许下次请求重试。
 * 路由入口应 `await hydrateStore()`——保证读命中，且消除水合与并发写的覆盖竞态。 */
export function hydrateStore(): Promise<void> {
  const g = globalThis as unknown as { __medimatch_phase3_hydrate?: Promise<void> };
  if (!g.__medimatch_phase3_hydrate) {
    g.__medimatch_phase3_hydrate = hydrateAll(getStore()).catch((err) => {
      g.__medimatch_phase3_hydrate = undefined;
      console.warn("Upstash initial load failed:", err);
    });
  }
  return g.__medimatch_phase3_hydrate;
}

/** 差异刷盘：把进程内原地改动的状态（任务进度/报告解锁等）补写到 Upstash。 */
export async function flushStore(): Promise<void> {
  const store = getStore();
  await Promise.all([
    store.uploads.syncToRemote(),
    store.tasks.syncToRemote(),
    store.reports.syncToRemote(),
    store.sessions.syncToRemote(),
    store.otps.syncToRemote(),
    store.users.syncToRemote(),
    store.groups.syncToRemote(),
    store.paymentOrders.syncToRemote(),
  ]).then(() => undefined);
}

// ---------------------------------------------------------------------------
// 工具函数
// ---------------------------------------------------------------------------
export function iso(timestamp: number): string {
  return new Date(timestamp).toISOString();
}

export function httpError(status: number, detail: string): { status: number; body: Record<string, unknown> } {
  return { status, body: { detail } };
}

function formatSpecialty(specialty: RecommendedSpecialty): string {
  const dept = specialty.department || "";
  const sub = specialty.sub_specialty || "";
  if (!sub || sub === dept) return dept;
  return `${dept}（${sub}）`;
}

/** 阶段1 免费直通：无支付，分析完成即视为已解锁（对齐后端测试邮箱 free_direct 路径）。 */
function markReportPaid(report: ReportRecord): void {
  if (!report.paid_order_id) {
    report.paid_order_id = "STAGE1_FREE";
    report.paid_at = Date.now();
  }
}

// ---------------------------------------------------------------------------
// 会话（阶段1 最小实现；生产用 secure cookie + 持久化留到阶段2+）
// ---------------------------------------------------------------------------
export function findSession(token: string | null): SessionRecord | null {
  if (!token || token.length > 256) return null;
  const store = getStore();
  const session = store.sessions.get(token);
  if (!session) return null;
  return session;
}

export function ensureSession(token: string | null): { session: SessionRecord; token: string; isNew: boolean } {
  const existing = findSession(token);
  if (existing) return { session: existing, token: existing.token, isNew: false };
  const store = getStore();
  const fresh: SessionRecord = {
    token: randomUUID(),
    report_ids: [],
    created_at: Date.now(),
  };
  store.sessions.set(fresh.token, fresh);
  return { session: fresh, token: fresh.token, isNew: true };
}

export function sessionOwnsReport(session: SessionRecord | null, reportId: string): boolean {
  if (!session) return false;
  return session.report_ids.includes(reportId);
}

// ---------------------------------------------------------------------------
// 文本提取（阶段1 最小实现）
// ---------------------------------------------------------------------------
// PDF 文本提取已决策迁移到前端（pdf.js），后端 analyze 只做 AI 分析。阶段1 为
// 保持前端契约不变（前端仍上传原始文件、传 file_ids），这里提供最小可用提取：
//   - 纯文本（.txt/.md/text/*）→ 直接解码
//   - PDF → 尽力而为地抽取文本流（FlateDecode + 文本显示算子）
//   - 图片（OCR 需视觉模型）与 zip 解包 → 阶段1 暂不支持，返回空并报错
// 阶段2 前端接入 pdf.js 后，analyze 将直接接收已提取文本，此函数可移除。

function decodeUtf8(bytes: Uint8Array): string {
  try {
    const decoded = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    // 大量替换符说明不是 UTF-8（如 GBK），回退 latin1 保留字节。
    const replacementCount = (decoded.match(/\uFFFD/g) || []).length;
    if (replacementCount > 0 && replacementCount > decoded.length * 0.01) {
      return new TextDecoder("latin1").decode(bytes);
    }
    return decoded;
  } catch {
    return "";
  }
}

function unescapePdfString(raw: string): string {
  // PDF 字符串转义：\n \r \t \b \f \( \) \\ 以及 \ooo 八进制。
  return raw.replace(
    /\\([nrtbf()\\]|[0-7]{1,3})/g,
    (_m, code: string) => {
      if (code === "n") return "\n";
      if (code === "r") return "\r";
      if (code === "t") return "\t";
      if (code === "b") return "\b";
      if (code === "f") return "\f";
      if (/^[0-7]{1,3}$/.test(code)) return String.fromCharCode(parseInt(code, 8));
      return code; // ( ) \ 去掉反斜杠
    },
  );
}

function extractPdfTextOperators(content: string): string {
  const out: string[] = [];
  // ( ... ) Tj
  const tj = /\(((?:\\.|[^\\()])*)\)\s*Tj/g;
  let m: RegExpExecArray | null;
  while ((m = tj.exec(content)) !== null) {
    out.push(unescapePdfString(m[1]));
  }
  // [ (..) (..) ] TJ
  const tjArray = /\[((?:[^[\]]|\((?:\\.|[^\\()])*\))*)\]\s*TJ/g;
  while ((m = tjArray.exec(content)) !== null) {
    const inner = m[1];
    const parts = inner.match(/\((?:\\.|[^\\()])*\)/g);
    if (parts) {
      for (const part of parts) {
        out.push(unescapePdfString(part.slice(1, -1)));
      }
    }
  }
  return out.join(" ");
}

// ASCII85Decode：PDF 打印安全编码（reportlab、部分 Word 导出常用 [/ASCII85Decode /FlateDecode] 组合）。
function ascii85Decode(input: string): Buffer {
  const out: number[] = [];
  let group: number[] = [];
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === "~" && input[i + 1] === ">") break; // EOD
    if (c === "z" && group.length === 0) {
      out.push(0, 0, 0, 0);
      continue;
    }
    const v = c.charCodeAt(0) - 33;
    if (v < 0 || v > 84) continue; // 跳过空白与非法字符
    group.push(v);
    if (group.length === 5) {
      let val = 0;
      for (const g of group) val = val * 85 + g;
      out.push((val >>> 24) & 0xff, (val >>> 16) & 0xff, (val >>> 8) & 0xff, val & 0xff);
      group = [];
    }
  }
  if (group.length > 1) {
    // 组内不足 5 个：'u'(84) 填充后按实际字节输出。
    const n = group.length;
    while (group.length < 5) group.push(84);
    let val = 0;
    for (const g of group) val = val * 85 + g;
    const bytes = [(val >>> 24) & 0xff, (val >>> 16) & 0xff, (val >>> 8) & 0xff, val & 0xff];
    out.push(...bytes.slice(0, n - 1));
  }
  return Buffer.from(out);
}

// 解析流字典 /Filter 声明（数组或单个名称）。
function parseStreamFilters(dict: string): string[] {
  if (!dict) return [];
  const m = dict.match(/\/Filter\s*(\[([^\]]*)\]|\/(\w+))/);
  if (!m) return [];
  if (m[2] !== undefined) {
    return [...m[2].matchAll(/\/(\w+)/g)].map((x) => x[1]);
  }
  return m[3] ? [m[3]] : [];
}

function extractPdfText(bytes: Uint8Array): string {
  const raw = new TextDecoder("latin1").decode(bytes);
  const texts: string[] = [];
  // 带流字典匹配：/Filter 决定解码链；lookahead 防止跨对象错配。
  const streamRe = /(<<(?:(?!>>)[\s\S]){0,600}>>)?[\s]{0,10}stream\r?\n([\s\S]*?)endstream/g;
  let m: RegExpExecArray | null;
  while ((m = streamRe.exec(raw)) !== null) {
    const dict = m[1] || "";
    let content = m[2];
    if (content.startsWith("\r\n")) content = content.slice(2);
    else if (content.startsWith("\n")) content = content.slice(1);
    const filters = parseStreamFilters(dict);
    let buf: Buffer<ArrayBufferLike> = Buffer.from(content, "latin1");
    let decoded: string | null = null;
    if (filters.length === 0) {
      // 无声明：先试 inflate（兼容仅 Flate 的流），失败按未压缩处理。
      try {
        decoded = new TextDecoder("latin1").decode(inflateSync(buf));
      } catch {
        decoded = content;
      }
    } else {
      let ok = true;
      for (const f of filters) {
        try {
          if (f === "ASCII85Decode") buf = ascii85Decode(buf.toString("latin1"));
          else if (f === "FlateDecode") buf = inflateSync(buf);
          else {
            ok = false; // 不认识的 filter（LZW/CCITT/DCT 等），放弃该流。
            break;
          }
        } catch {
          ok = false;
          break;
        }
      }
      if (ok) decoded = new TextDecoder("latin1").decode(buf);
    }
    if (decoded) texts.push(extractPdfTextOperators(decoded));
  }
  // 顶层未放进 stream 的文本（部分 PDF 不压缩）。
  texts.push(extractPdfTextOperators(raw));
  const joined = texts.filter((t) => t.trim()).join("\n").replace(/[ \t]+\n/g, "\n").trim();
  return joined;
}

// ---------------------------------------------------------------------------
// 上传字节持久化：Vercel serverless 无共享本地磁盘，bytes 独立 key 存 Upstash。
// 不参与水合（避免冷启动拉全部文件字节）；分析/分组前用 ensureUploadBytes 按需读取。
// ---------------------------------------------------------------------------
const UPLOAD_BYTES_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 天，对齐后端临时文件清理周期

async function persistUploadBytes(fileId: string, bytes: Uint8Array): Promise<void> {
  if (!bytes.byteLength) return;
  const { client, prefix } = resolveStoreConfig();
  if (!client) return; // 内存回退模式：上传与分析同实例，无需持久化
  const b64 = Buffer.from(bytes).toString("base64");
  try {
    await client.command(
      "SET",
      `${prefix}:upload_bytes:${fileId}`,
      b64,
      "EX",
      String(UPLOAD_BYTES_TTL_SECONDS),
    );
  } catch (err) {
    console.warn("Upload bytes persist failed:", err instanceof Error ? err.message : err);
  }
}

export async function ensureUploadBytes(upload: StoredUpload): Promise<void> {
  if (upload.bytes.byteLength > 0) return;
  const { client, prefix } = resolveStoreConfig();
  if (!client) return;
  try {
    const raw = (await client.command("GET", `${prefix}:upload_bytes:${upload.file_id}`)) as
      | string
      | null;
    if (typeof raw === "string" && raw.length > 0) {
      upload.bytes = new Uint8Array(Buffer.from(raw, "base64"));
    }
  } catch (err) {
    console.warn("Upload bytes fetch failed:", err instanceof Error ? err.message : err);
  }
}

export function extractTextFromUpload(upload: StoredUpload): string {
  const filename = upload.filename.toLowerCase();
  const contentType = (upload.content_type || "").toLowerCase();
  const bytes = upload.bytes;

  if (contentType.startsWith("text/") || /\.(txt|md|text)$/.test(filename)) {
    return decodeUtf8(bytes).trim();
  }
  if (contentType === "application/pdf" || filename.endsWith(".pdf")) {
    return extractPdfText(bytes);
  }
  // 图片 / 压缩包：阶段1 不做 OCR 与解压（OCR 需视觉模型、zip 需解包，后续阶段接入）。
  return "";
}

// ---------------------------------------------------------------------------
// 核心链路：病历文本 -> ReportData + 渲染 HTML
// ---------------------------------------------------------------------------
export interface RunAnalysisChainOptions {
  chiefComplaint?: string;
  language?: string;
  generatedAt?: string | null;
  reportId?: string;
}

export async function runAnalysisChain(
  text: string,
  options: RunAnalysisChainOptions = {},
): Promise<AnalysisChainResult> {
  const source = (text || "").trim();
  if (!source) {
    throw new Error("未提取到可分析的病历文本");
  }
  const language = normalizeLanguage(options.language ?? DEFAULT_LANGUAGE);
  const generatedAt = options.generatedAt ?? new Date().toISOString();

  // 1) 识别层：文本 -> 结构化病历
  const analysis: MedicalAnalysis = await recognizeMedicalText(source, options.chiefComplaint || "");

  // 2) 时间线
  const timeline: TimelineEvent[] = await buildTimeline(analysis);

  // 3) 医生匹配（确定性路径）
  const specialty = analysis.recommended_specialty;
  const match: DoctorMatchResult = matchDoctors({
    medical_summary: analysis.medical_summary,
    timeline,
    recommended_specialty: specialty,
  });

  // 科室方向一致性校验：不一致时丢弃 matcher 医生列表（对齐 _execute）。
  const consistent = isSpecialtyConsistent(specialty, match);
  const matchedDoctors: MatchedDoctor[] = consistent ? match.doctors.slice(0, 3) : [];

  // 4) v3 报告生成 + 审计。
  //    忠实保留 Python 后端降级语义：v3 生成失败不阻断整体分析。
  //    generateReportV3 内部 auditReportV3 的严格客观边界校验（score/activity 白名单、
  //    numeric_consistency 逐字匹配）不满足时抛 ReportV3AuditError，此处 catch 住并降级
  //    到确定性基础报告（buildFallbackReportV3，不依赖 AI），分析 status 仍为 success。
  let report_v3: ReportData;
  let report_v3_audit: ReportV3AuditReceipt;
  let evidence_query: EvidenceQuery;
  try {
    const generated = await generateReportV3({
      analysis,
      recommendedSpecialty: specialty,
      matchResult: match,
      matchedDoctors,
      language,
      generatedAt,
    });
    report_v3 = generated.report_v3;
    report_v3_audit = generated.report_v3_audit;
    evidence_query = generated.evidence_query;
  } catch (err) {
    const fallback = buildFallbackReportV3({
      analysis,
      matchedDoctors,
      language,
      generatedAt,
    });
    report_v3 = fallback.report_v3;
    report_v3_audit = fallback.report_v3_audit;
    evidence_query = fallback.evidence_query;
  }

  // 5) 渲染层：ReportData -> HTML 单文件（浏览器打印为 PDF）
  const rendered_html = renderReportHtml(report_v3, { reportId: options.reportId });

  return {
    status: "success",
    medical_summary: analysis.medical_summary,
    timeline,
    recommended_specialty: specialty,
    matched_doctors: matchedDoctors,
    report_v3,
    report_v3_audit,
    evidence_query,
    rendered_html,
    emergency_message: match.emergency_message ?? null,
    safety_notes: match.safety_notes ?? [],
  };
}

// ---------------------------------------------------------------------------
// 公开响应构造（对齐后端 _task_public / _report_metadata / _free_preview）
// ---------------------------------------------------------------------------
const PREVIEW_STRING_FIELDS = new Set([
  "summary", "specialty", "disclaimer", "emergency_message", "message",
]);
const PREVIEW_LIST_FIELDS = new Set([
  "key_findings", "recommendations", "safety_notes", "locked_sections",
]);

function sanitizePreview(value: Record<string, unknown>): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const key of Array.from(PREVIEW_STRING_FIELDS)) {
    const item = value[key];
    if (typeof item === "string") safe[key] = item.slice(0, 20000);
  }
  for (const key of Array.from(PREVIEW_LIST_FIELDS)) {
    const item = value[key];
    if (Array.isArray(item)) {
      safe[key] = item
        .slice(0, 100)
        .filter((entry): entry is string => typeof entry === "string")
        .map((entry) => entry.slice(0, 20000));
    }
  }
  return safe;
}

function buildFreePreview(result: AnalysisChainResult): Record<string, unknown> {
  const summary = buildPreviewSummary(result);
  const candidate: Record<string, unknown> = {
    summary,
    specialty: formatSpecialty(result.recommended_specialty),
    locked_sections: [],
  };
  if (result.emergency_message) candidate.emergency_message = result.emergency_message;
  if (result.safety_notes?.length) candidate.safety_notes = result.safety_notes;
  return sanitizePreview(candidate);
}

function buildPreviewSummary(result: AnalysisChainResult): string {
  const ms = result.medical_summary;
  const lines: string[] = [];
  if (ms.chief_complaint) lines.push(`主诉：${ms.chief_complaint}`);
  if (ms.diagnosis) lines.push(`诊断：${ms.diagnosis}`);
  if (ms.key_findings?.length) lines.push(`关键发现：${ms.key_findings.join("；")}`);
  if (!lines.length) lines.push("分析已完成，完整报告可在下载后查看。");
  return lines.join("\n");
}

export function taskPublic(task: TaskRecord): Record<string, unknown> {
  const body: Record<string, unknown> = {
    task_id: task.task_id,
    status: task.status,
    current_step: task.current_step,
    progress: task.progress,
    file_ids: task.file_ids,
    created_at: iso(task.created_at),
    updated_at: iso(task.updated_at),
    status_url: `/api/status/${task.task_id}`,
    preview: task.status === "completed" && task.preview ? task.preview : null,
    payment_required: false, // 阶段1 免费直通
    code_version: CODE_VERSION,
  };
  if (task.status === "failed") {
    body.error = task.error || "Analysis failed.";
  }
  // 多患者分组元数据（对齐后端 _patient_metadata）。
  if (task.group_id) {
    body.group_id = task.group_id;
    body.patient_id = task.patient_id;
    body.patient_name = task.patient_name;
    body.patient_mrn = task.patient_mrn;
    body.source_page_numbers = task.source_page_numbers ? [...task.source_page_numbers] : [];
  }
  return body;
}

export function reportMetadata(report: ReportRecord, task: TaskRecord | null): Record<string, unknown> {
  return {
    report_id: report.report_id,
    task_id: report.task_id,
    status: task ? task.status : "expired",
    current_step: task ? task.current_step : "expired",
    progress: task ? task.progress : 0,
    created_at: iso(report.created_at),
    expires_at: iso(report.expires_at),
    payment_verified: Boolean(report.paid_order_id),
    payment_required: false, // 阶段1 免费直通
    analysis_retry_available: false,
    paid_at: report.paid_at ? iso(report.paid_at) : null,
  };
}

// ---------------------------------------------------------------------------
// 上传
// ---------------------------------------------------------------------------
export interface UploadFileInput {
  filename: string;
  content_type: string;
  bytes: Uint8Array;
}

export interface UploadOutcome {
  status: number;
  body: Record<string, unknown>;
  sessionToken?: string; // 新建会话时返回给 route 设置 cookie
}

export async function storeUploads(
  files: UploadFileInput[],
  cookieToken: string | null,
): Promise<UploadOutcome> {
  if (!files.length) return httpError(400, "At least one file is required.");
  if (files.length > MAX_FILES_PER_BATCH) {
    return httpError(400, `No more than ${MAX_FILES_PER_BATCH} files may be uploaded at once.`);
  }

  const { session, token, isNew } = ensureSession(cookieToken);
  const store = getStore();
  const createdIds: string[] = [];
  const responses: Record<string, unknown>[] = [];
  const bytePersistJobs: Promise<void>[] = [];

  for (const file of files) {
    const originalName = (file.filename || "").replace(/\0/g, "").split(/[\\/]/).pop() || "";
    if (!originalName) return httpError(400, "Every upload must have a filename.");

    const dot = originalName.lastIndexOf(".");
    const extension = dot >= 0 ? originalName.slice(dot).toLowerCase() : "";
    if (!ALLOWED_EXTENSIONS.includes(extension)) {
      return httpError(
        400,
        `Unsupported file type '${extension || "(none)"}'. Allowed types: jpg, jpeg, png, webp, bmp, gif, tif, tiff, heic, heif, pdf, zip.`,
      );
    }
    if (file.bytes.byteLength > MAX_FILE_SIZE) {
      return httpError(413, `File '${originalName}' exceeds the 20 MB size limit.`);
    }

    const file_id = randomUUID();
    const record: StoredUpload = {
      file_id,
      filename: originalName,
      content_type: file.content_type || "",
      size: file.bytes.byteLength,
      status: "uploaded",
      bytes: file.bytes,
      created_at: Date.now(),
    };
    store.uploads.set(file_id, record);
    createdIds.push(file_id);
    bytePersistJobs.push(persistUploadBytes(file_id, record.bytes));
    responses.push({
      file_id: record.file_id,
      filename: record.filename,
      size: record.size,
      content_type: record.content_type,
      status: record.status,
    });
  }

  // 上传响应前确保字节已持久化（跨实例分析依赖）；失败仅告警不阻塞（极小概率，后续迁移 Vercel Blob）。
  await Promise.all(bytePersistJobs).catch(() => undefined);

  // 上传的 uploads/sessions 元数据也必须立即落盘——否则 analyze/轮询打到另一实例时
  // 水合不到 session 和 upload 记录（依赖 analyze 的 flushStore 顺带落盘太脆弱）。
  try {
    await flushStore();
  } catch (err) {
    console.warn("storeUploads flush failed (non-fatal):", err instanceof Error ? err.message : err);
  }

  return {
    status: 200,
    body: {
      status: "success",
      count: responses.length,
      file_ids: createdIds,
      files: responses,
    },
    sessionToken: isNew ? token : undefined,
  };
}

// ---------------------------------------------------------------------------
// 分析（创建任务 + 报告，串行执行链路）
// ---------------------------------------------------------------------------
export interface StartAnalysisParams {
  file_ids: string[];
  chief_complaint?: string;
  language?: string;
  email?: string | null;
  wait?: boolean; // wait=true 同步等待完成；false 后台执行（前端默认 false）
  cookieToken: string | null;
}

export interface AnalyzeOutcome {
  status: number;
  body: Record<string, unknown>;
  sessionToken?: string;
}

export async function startAnalysis(params: StartAnalysisParams): Promise<AnalyzeOutcome> {
  const store = getStore();
  const fileIds = Array.isArray(params.file_ids) ? params.file_ids : [];
  if (!fileIds.length) {
    return { status: 400, body: { detail: "At least one file_id is required." } };
  }

  // 校验文件都在且属于本会话可访问（阶段1 仅校验存在性）。
  const uploads: StoredUpload[] = [];
  for (const fileId of fileIds) {
    const upload = store.uploads.get(fileId);
    if (!upload) {
      return { status: 400, body: { detail: `Unknown file_id: ${fileId}` } };
    }
    uploads.push(upload);
  }

  const language = normalizeLanguage(params.language ?? DEFAULT_LANGUAGE);
  const { session, token, isNew } = ensureSession(params.cookieToken);
  const now = Date.now();

  // 任务 + 报告同源创建。
  const task_id = randomUUID();
  const report_id = randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
  const access_code = randomUUID().slice(0, 8).toUpperCase();

  const report: ReportRecord = {
    report_id,
    task_id,
    file_ids: [...fileIds],
    access_code,
    access_code_consumed: false,
    created_at: now,
    expires_at: now + REPORT_TTL_SECONDS * 1000,
    paid_order_id: null,
    paid_at: null,
    owner_user_id: null,
    pending_email: params.email ?? null,
  };

  const task: TaskRecord = {
    task_id,
    report_id,
    file_ids: [...fileIds],
    created_at: now,
    updated_at: now,
    email: params.email ?? null,
    chief_complaint: params.chief_complaint || "",
    language,
    status: "queued",
    current_step: "queued",
    progress: 0,
    error: null,
    error_status: 0,
    preview: null,
    result: null,
  };

  store.tasks.set(task_id, task);
  store.reports.set(report_id, report);
  session.report_ids.push(report_id);

  for (const upload of uploads) {
    upload.status = "analyzing";
    upload.analysis_task_id = task_id;
  }
  // 202 返回前同步落盘：保证跨实例 status 轮询能读到任务（serverless 多实例无共享内存）。
  try {
    await flushStore();
  } catch (err) {
    console.warn("Upstash task persist failed:", err);
  }

  const recovery = { report_id, access_code };
  const taskBody = () => ({ ...taskPublic(task), ...recovery });

  if (params.wait) {
    // 同步等待完成（本地自测用）
    await executeTask(task, uploads);
    return { status: 200, body: taskBody(), sessionToken: isNew ? token : undefined };
  }

  // 后台执行：前端轮询 /status/{task_id}。Vercel serverless 响应返回后实例冻结，
  // 必须用 waitUntil 保证后台任务在 maxDuration 内跑完。
  const bgPromise = executeTask(task, uploads).catch(() => {
    /* executeTask 内部已捕获并写入 task.error */
  });
  waitUntil(bgPromise);

  return { status: 202, body: taskBody(), sessionToken: isNew ? token : undefined };
}

// ---------------------------------------------------------------------------
// 任务执行（状态机推进）
// ---------------------------------------------------------------------------
export async function executeTask(task: TaskRecord, uploads: StoredUpload[]): Promise<void> {
  const store = getStore();
  const update = (current_step: string, progress: number) => {
    task.status = "processing";
    task.current_step = current_step;
    task.progress = progress;
    task.updated_at = Date.now();
  };

  try {
    update("validating_uploaded_files", 5);

    // 提取文本（阶段1 最小实现；PDF 前端提取在阶段2 接入）。
    const parts: string[] = [];
    for (const upload of uploads) {
      await ensureUploadBytes(upload); // 跨实例场景：内存无 bytes，从 Upstash 按需读取
      const text = extractTextFromUpload(upload);
      if (text) parts.push(text);
    }
    const combinedText = parts.join("\n\n").trim();
    if (!combinedText) {
      throw new Error(
        "无法从上传文件中提取文本。图片 OCR 与 PDF 前端提取将在后续阶段接入，请上传文本型 PDF 或文本文件。",
      );
    }

    await finalizeTaskWithText(task, combinedText);
  } catch (err) {
    task.status = "failed";
    task.current_step = "failed";
    task.error = err instanceof Error ? err.message : "Analysis failed.";
    task.error_status = 500;
    task.updated_at = Date.now();
    try {
      await flushStore();
    } catch (flushErr) {
      console.warn("Upstash failure persist failed:", flushErr);
    }
  }
}

/**
 * 在给定已提取文本上推进分析状态机，直至完成/失败。
 * 供单文件链路（executeTask）与多患者分组确认链路（每组患者已拼接好文本）复用。
 */
export async function finalizeTaskWithText(task: TaskRecord, text: string): Promise<void> {
  const store = getStore();
  const update = (current_step: string, progress: number) => {
    task.status = "processing";
    task.current_step = current_step;
    task.progress = progress;
    task.updated_at = Date.now();
  };

  try {
    update("ocr_recognizing", 25);
    // 进度落盘：让跨实例 status 轮询看到 processing 状态（而非 404）。
    try {
      await flushStore();
    } catch (err) {
      console.warn("Upstash progress persist failed:", err);
    }
    // Promise.race 强制超时：AbortSignal.timeout 对挂起的 TCP 连接可能不生效，
    // 导致实例被 Vercel 冻结时 task 永远卡 processing。45s 强制失败确保 task 状态可读。
    const AI_CHAIN_TIMEOUT_MS = 45_000;
    const result = await Promise.race([
      runAnalysisChain(text, {
        chiefComplaint: task.chief_complaint,
        language: task.language,
        reportId: task.report_id,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("AI 分析超时（45秒），请稍后重试")), AI_CHAIN_TIMEOUT_MS)
      ),
    ]);

    task.result = result;
    task.preview = buildFreePreview(result);
    update("completed", 100);
    task.status = "completed";
    task.current_step = "completed";
    task.updated_at = Date.now();

    // 阶段1 免费直通：完成即解锁完整报告（对齐后端测试邮箱 free_direct）。
    const report = store.reports.get(task.report_id);
    if (report) markReportPaid(report);
    try {
      await flushStore();
    } catch (err) {
      console.warn("Upstash completion persist failed:", err);
    }
  } catch (err) {
    task.status = "failed";
    task.current_step = "failed";
    task.error = err instanceof Error ? err.message : "Analysis failed.";
    task.error_status = 500;
    task.updated_at = Date.now();
    try {
      await flushStore();
    } catch (flushErr) {
      console.warn("Upstash failure persist failed:", flushErr);
    }
  }
}

// ---------------------------------------------------------------------------
// 查询：status / reports
// ---------------------------------------------------------------------------
export interface QueryOutcome {
  status: number;
  body: Record<string, unknown>;
}

export async function getTaskStatus(taskId: string, cookieToken: string | null): Promise<QueryOutcome> {
  const store = getStore();
  // 水合兜底：内存未命中时从 Upstash 单条 read-through（防冷启动水合失败导致 404）
  let task = store.tasks.get(taskId);
  if (!task) task = (await store.tasks.readThrough(taskId)) ?? undefined;
  if (!task) {
    return httpError(404, `Task not found. [diag tasks=${store.tasks.size}]`);
  }

  let session = findSession(cookieToken);
  if (!session && cookieToken) {
    session = (await store.sessions.readThrough(cookieToken)) ?? null;
  }
  let report = store.reports.get(task.report_id);
  if (!report) report = (await store.reports.readThrough(task.report_id)) ?? undefined;
  if (!report || !sessionOwnsReport(session, report.report_id)) {
    const diag = `sess=${session ? "hit" : "miss"} rep=${report ? "hit" : "miss"}`;
    return httpError(404, `Task not found. [diag ${diag}]`);
  }

  return {
    status: 200,
    body: {
      ...taskPublic(task),
      report_id: report.report_id,
      expires_at: iso(report.expires_at),
      payment_verified: Boolean(report.paid_order_id),
    },
  };
}

export function listReports(cookieToken: string | null): QueryOutcome {
  const store = getStore();
  const session = findSession(cookieToken);
  if (!session) return { status: 200, body: { reports: [] } };

  const now = Date.now();
  const items: Record<string, unknown>[] = [];
  for (const reportId of session.report_ids) {
    const report = store.reports.get(reportId);
    if (!report || report.expires_at <= now) continue;
    const task = store.tasks.get(report.task_id) ?? null;
    items.push(reportMetadata(report, task));
  }
  items.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return { status: 200, body: { reports: items } };
}

export function getReportDetail(reportIdRaw: string, cookieToken: string | null): QueryOutcome {
  const store = getStore();
  const reportId = reportIdRaw.trim().toUpperCase();
  const report = store.reports.get(reportId);
  const session = findSession(cookieToken);

  if (!report || report.expires_at <= Date.now() || !sessionOwnsReport(session, reportId)) {
    return httpError(404, "Report not found.");
  }

  const task = store.tasks.get(report.task_id);
  if (!task) return httpError(410, "The analysis result has expired.");

  const response: Record<string, unknown> = {
    ...reportMetadata(report, task),
    file_ids: [...report.file_ids],
    updated_at: iso(task.updated_at),
    preview: task.status === "completed" && task.preview ? task.preview : null,
  };
  if (task.status === "failed") {
    response.error = task.error || "Analysis failed.";
  }

  // 阶段1 免费直通：完成即返回完整 v3 报告（对齐后端 paid + completed 的返回路径）。
  if (report.paid_order_id && task.status === "completed" && task.result) {
    response.report_v3 = task.result.report_v3;
    response.report_v3_audit = task.result.report_v3_audit;
  }

  return { status: 200, body: response };
}

// ---------------------------------------------------------------------------
// 领取报告（对齐后端 POST /api/reports/claim）
// ---------------------------------------------------------------------------
export interface ClaimOutcome {
  status: number;
  body: Record<string, unknown>;
  sessionToken?: string; // 领取成功后新建会话，返回给 route 设置 cookie
}

/**
 * 用 report_id + 一次性提取码（access_code）领取报告，并把报告归属迁移到新会话。
 * 阶段1 直接比对 access_code 明文并标记 access_code_consumed；盐哈希校验留到 Redis 阶段。
 */
export async function claimReport(
  reportIdRaw: string,
  accessCodeRaw: string,
  cookieToken: string | null,
): Promise<ClaimOutcome> {
  const store = getStore();
  const reportId = (reportIdRaw || "").trim().toUpperCase();
  const accessCode = (accessCodeRaw || "").trim();

  // 对齐后端 claim 的 403 判定：不存在 / 过期 / 已消费 / 提取码不匹配，统一返回 403。
  const report = store.reports.get(reportId);
  if (
    !report ||
    report.expires_at <= Date.now() ||
    report.access_code_consumed ||
    report.access_code !== accessCode
  ) {
    return httpError(403, "Report ID or access code is invalid.");
  }

  // 领取：标记一次性提取码已消费，并把旧会话的报告归属迁移到新会话（对齐后端
  // old-session revocation + report_ids 迁移）。阶段1 不迁移 uploads 所有权。
  const oldSession = findSession(cookieToken);
  const newToken = randomUUID();
  const newSession: SessionRecord = {
    token: newToken,
    report_ids: oldSession ? [...oldSession.report_ids] : [],
    created_at: Date.now(),
  };
  if (!newSession.report_ids.includes(reportId)) {
    newSession.report_ids.push(reportId);
  }

  // 安全关键：跨表事务（先落库、后可见，对齐后端 _commit_durable）。消费一次性提取码
  // 放在最后一个操作，任一步失败都可安全重试，绝不暴露未持久化的新会话 cookie。
  // 注意：用 candidate 副本而非原地改写 live report，避免提交前污染内存。
  const claimedReport: ReportRecord = { ...report, access_code_consumed: true };
  const operations: DurableOperation[] = [
    { store: store.sessions, action: "set", key: newToken, item: newSession },
  ];
  if (oldSession) {
    operations.push({ store: store.sessions, action: "delete", key: oldSession.token });
  }
  operations.push({ store: store.reports, action: "set", key: reportId, item: claimedReport });

  try {
    await commitDurable(operations);
  } catch {
    return httpError(503, "Report recovery was not saved. Please try again.");
  }

  const task = store.tasks.get(report.task_id) ?? null;
  return {
    status: 200,
    body: {
      status: "claimed",
      report: reportMetadata(claimedReport, task),
    },
    sessionToken: newToken,
  };
}

// ---------------------------------------------------------------------------
// 报告 PDF（对齐后端 GET /api/reports/{report_id}/pdf）
// ---------------------------------------------------------------------------
export interface PdfOutcome {
  status: number;
  contentType: "text/html" | "application/json";
  body: string | Record<string, unknown>;
}

/**
 * 付费 PDF 下载。阶段1 支付（阶段3）尚未实现，先降级：校验 report 存在 + session 权限后，
 * 用 render-report.ts 的 renderReportHtml 生成 HTML 返回（Content-Type text/html，浏览器打印成
 * PDF）；未付费时返回 403。真实 .pdf 字节流留到支付阶段接入后再补。
 */
export function renderReportPdf(reportIdRaw: string, cookieToken: string | null): PdfOutcome {
  const store = getStore();
  const reportId = (reportIdRaw || "").trim().toUpperCase();
  const report = store.reports.get(reportId);
  const session = findSession(cookieToken);

  if (!report || report.expires_at <= Date.now() || !sessionOwnsReport(session, reportId)) {
    return { status: 404, contentType: "application/json", body: { detail: "Report not found." } };
  }

  const task = store.tasks.get(report.task_id);
  if (!task) {
    return {
      status: 410,
      contentType: "application/json",
      body: { detail: "The analysis result has expired." },
    };
  }

  // 阶段1 免费直通下报告完成即视为已付费；此分支仅在支付流程接入后生效。
  if (!report.paid_order_id) {
    return {
      status: 403,
      contentType: "application/json",
      body: {
        detail: "The full report PDF is available after payment. The free preview remains available.",
      },
    };
  }

  if (task.status !== "completed" || !task.result) {
    return {
      status: 409,
      contentType: "application/json",
      body: { detail: "The report PDF is not ready yet." },
    };
  }

  const html = renderReportHtml(task.result.report_v3, { reportId });
  return { status: 200, contentType: "text/html", body: html };
}

// ---------------------------------------------------------------------------
// 阶段2/4 模块：认证 OTP + 多患者分组（从独立模块聚合导出，避免 single-entry 分散）
// ---------------------------------------------------------------------------
export * from "./upstash-store";
export * from "./patient-split";
export * from "./auth";
export * from "./multi-patient";
export * from "./payment";
