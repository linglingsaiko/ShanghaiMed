// ===========================================================================
// MediMatch 多患者分组（阶段4 迁移）：分组状态 + 确认（创建每患者任务/报告）
// ===========================================================================
//
// 忠实对齐后端 api/main.py 的
//   GET  /api/multi-patient/groups/{group_id}
//   POST /api/multi-patient/groups/{group_id}/confirm
// 与 _validate_group_confirmation / _group_public / _group_for_session_locked 语义。
//
// 确定性身份提取 + 分组/继承/冲突判定在 patient-split.ts（纯逻辑，独立可测）。
// 本模块负责：分组访问控制、确认校验、按患者拆出任务/报告、免费直通下推进分析。
//
// 文本提取说明：多患者 PDF 的「每页文本」由前端 pdf.js 提供（patient-split 的
// buildBatchPreview 接收 PageText[][]）。阶段2 后端只有 extractTextFromUpload
// 的合并文本，故确认时按「每文件一页」降级重建预览——这只对「多文件=多患者」
// 场景成立；单 PDF 内多患者的分页拆分需前端 pdf.js 接入后把每页文本传给分组
// 创建与确认流程（部署阶段残留项）。
// ---------------------------------------------------------------------------

import { createHash, randomBytes, randomUUID } from "node:crypto";

import {
  ensureUploadBytes,
  extractTextFromUpload,
  finalizeTaskWithText,
  findSession,
  getStore,
  httpError,
  iso,
  taskPublic,
  type MultiPatientGroup,
  type ReportRecord,
  type SessionRecord,
  type StoredUpload,
  type TaskRecord,
} from "./orchestrator";
import { isTestEmail, maskEmail } from "./auth";
import {
  buildBatchPreview,
  previewTextForPages,
  type PageText,
  type PatientSplitPreview,
} from "./patient-split";

const RESULT_TTL_SECONDS = 30 * 24 * 3600; // 对齐后端 RESULT_TTL_SECONDS（30 天）

export interface ConfirmPatientPayload {
  patient_id: string;
  patient_name?: string | null;
  patient_mrn?: string | null;
  page_numbers: number[];
}

export interface ConfirmGroupPayload {
  patients?: ConfirmPatientPayload[];
  excluded_pages?: number[];
}

export interface MultiPatientOutcome {
  status: number;
  body: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// 报告 ID / 访问码 / 指纹 / 历史任务（对齐 report_security.py + report_refine.py）
// ---------------------------------------------------------------------------
function newReportId(): string {
  return `SM-${randomBytes(16).toString("hex").toUpperCase()}`;
}

function newAccessCode(): string {
  return randomBytes(24).toString("base64url");
}

function confirmedTextFingerprint(text: string): string {
  return createHash("sha256")
    .update(`medimatch-confirmed-patient-v1\0${text}`, "utf8")
    .digest("hex");
}

function countPriorTasks(store: ReturnType<typeof getStore>, fingerprint: string, excludeTaskId?: string): number {
  let n = 0;
  for (const task of store.tasks.values()) {
    if (excludeTaskId && task.task_id === excludeTaskId) continue;
    if (task.fingerprint !== fingerprint) continue;
    if (task.status !== "completed") continue;
    if (!task.result) continue;
    n += 1;
  }
  return n;
}

function findPriorTask(store: ReturnType<typeof getStore>, fingerprint: string): TaskRecord | null {
  let best: TaskRecord | null = null;
  for (const task of store.tasks.values()) {
    if (task.fingerprint !== fingerprint) continue;
    if (task.status !== "completed") continue;
    if (!task.result) continue;
    if (best === null || task.created_at > best.created_at) best = task;
  }
  return best;
}

// ---------------------------------------------------------------------------
// 访问控制 + 公开视图（对齐 _group_for_session_locked / _group_public）
// ---------------------------------------------------------------------------
function groupAccessible(group: MultiPatientGroup, session: SessionRecord | null): boolean {
  if (!session) {
    return group.owner_session_hash === null && group.owner_user_id === null;
  }
  return (
    group.owner_session_hash === session.token ||
    (group.owner_user_id !== null && group.owner_user_id === session.user_id) ||
    (group.owner_session_hash === null && group.owner_user_id === null)
  );
}

function groupPublic(group: MultiPatientGroup): Record<string, unknown> {
  const store = getStore();
  const reports = group.report_ids
    .map((reportId) => store.reports.get(reportId))
    .filter((report): report is ReportRecord => Boolean(report))
    .map((report) => {
      const task = store.tasks.get(report.task_id) ?? null;
      const publicBody = task
        ? taskPublic(task)
        : { status: "expired", current_step: "expired", progress: 0 };
      return {
        ...publicBody,
        report_id: report.report_id,
        access_code: report.access_code,
        task_id: report.task_id,
        patient_id: task?.patient_id ?? null,
      };
    });
  return {
    group_id: group.group_id,
    file_id: group.file_id,
    created_at: iso(group.created_at),
    expires_at: iso(group.expires_at),
    status: group.status,
    patients: group.patients,
    pages: group.pages,
    reports,
    chief_complaint: group.chief_complaint,
    email: group.email ? maskEmail(group.email) : null,
    language: group.language,
  };
}

// ---------------------------------------------------------------------------
// GET /api/multi-patient/groups/{group_id}
// ---------------------------------------------------------------------------
export function getMultiPatientGroup(groupIdRaw: string, cookieToken: string | null): MultiPatientOutcome {
  const groupId = (groupIdRaw || "").trim();
  const store = getStore();
  const group = store.groups.get(groupId);
  const session = findSession(cookieToken);
  if (!session || !group || group.expires_at <= Date.now() || !groupAccessible(group, session)) {
    return httpError(404, "Group not found.");
  }
  return { status: 200, body: groupPublic(group) };
}

// ---------------------------------------------------------------------------
// 确认校验（逐字对齐 _validate_group_confirmation）
// ---------------------------------------------------------------------------
export interface ConfirmationValidation {
  status: number;
  body: Record<string, unknown>;
  assignments?: Map<string, number[]>;
  texts?: Map<string, string>;
}

function dedupePreservingOrder(values: number[]): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const v of values) {
    if (!seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

export function validateGroupConfirmation(
  group: MultiPatientGroup,
  preview: PatientSplitPreview,
  payload: ConfirmGroupPayload,
): ConfirmationValidation {
  const expectedIds = new Set(group.patients.map((item) => String(item["patient_id"])));
  const suppliedPatients = payload.patients ?? [];
  const suppliedIds = suppliedPatients.map((item) => item.patient_id);
  if (
    suppliedIds.length !== new Set(suppliedIds).size ||
    suppliedIds.length !== expectedIds.size ||
    !suppliedIds.every((id) => expectedIds.has(id))
  ) {
    return httpError(422, "Confirm every detected patient exactly once.");
  }

  const allPages = new Set(preview.pages.map((page) => page["page_number"] as number));
  const skippedPages = new Set(
    preview.pages
      .filter((page) => !page["assignable"] && page["assignment"] === "skipped")
      .map((page) => page["page_number"] as number),
  );
  const conflictPages = new Set(
    preview.pages
      .filter((page) => page["assignment"] === "conflict")
      .map((page) => page["page_number"] as number),
  );
  const assignablePages = new Set(
    preview.pages
      .filter((page) => page["assignment"] !== "skipped")
      .map((page) => page["page_number"] as number),
  );

  const assignments = new Map<string, number[]>();
  const used = new Set<number>();
  for (const patient of suppliedPatients) {
    const pages = dedupePreservingOrder(patient.page_numbers);
    if (pages.length !== patient.page_numbers.length || pages.length === 0) {
      return httpError(422, "Each patient needs a non-empty, duplicate-free page list.");
    }
    if (pages.some((number) => number < 1 || !allPages.has(number))) {
      return httpError(422, "A confirmed page number is outside the source PDF.");
    }
    if (pages.some((number) => used.has(number))) {
      return httpError(422, "A source page cannot belong to two patients.");
    }
    if (pages.some((number) => conflictPages.has(number))) {
      return httpError(422, "A page containing multiple patient identities must be excluded, not assigned.");
    }
    for (const number of pages) used.add(number);
    assignments.set(patient.patient_id, [...pages].sort((a, b) => a - b));
  }

  const excluded = dedupePreservingOrder(payload.excluded_pages ?? []);
  if (excluded.length !== (payload.excluded_pages ?? []).length) {
    return httpError(422, "Excluded pages cannot contain duplicates.");
  }
  if (excluded.some((number) => number < 1 || !allPages.has(number))) {
    return httpError(422, "An excluded page number is outside the source PDF.");
  }
  if (excluded.some((number) => used.has(number))) {
    return httpError(422, "A page cannot be both assigned and excluded.");
  }
  if (![...conflictPages].every((number) => excluded.includes(number))) {
    return httpError(422, "Explicitly exclude every conflict page before analysis.");
  }
  const unresolved = [...assignablePages].filter(
    (number) => !used.has(number) && !excluded.includes(number),
  );
  if (unresolved.length) {
    return {
      status: 422,
      body: {
        detail: {
          message: "Every readable page must be assigned or excluded.",
          unresolved_pages: [...unresolved].sort((a, b) => a - b),
        },
      },
    };
  }

  // 跳过页永不进入源文本；被前端作为 excluded 提交属无害，直接忽略。
  void skippedPages;

  const texts = new Map<string, string>();
  for (const [patientId, pages] of assignments) {
    texts.set(patientId, previewTextForPages(preview, pages));
  }
  if ([...texts.values()].some((text) => !text.trim())) {
    return httpError(422, "Every confirmed patient must have readable source text.");
  }
  return { status: 200, body: {}, assignments, texts };
}

// ---------------------------------------------------------------------------
// POST /api/multi-patient/groups/{group_id}/confirm
// ---------------------------------------------------------------------------
export async function confirmMultiPatientGroup(
  groupIdRaw: string,
  payload: ConfirmGroupPayload,
  cookieToken: string | null,
  wait: boolean,
): Promise<MultiPatientOutcome> {
  const groupId = (groupIdRaw || "").trim();
  const store = getStore();
  const group = store.groups.get(groupId);
  const session = findSession(cookieToken);
  if (!session || !group || group.expires_at <= Date.now() || !groupAccessible(group, session)) {
    return httpError(404, "Group not found.");
  }
  if (group.status !== "awaiting_confirmation") {
    return httpError(409, "This patient split was already confirmed.");
  }

  // 重新读取源文件字节，重建确定性分页预览（不重复持久化医学文本）。
  const uploads = group.file_ids
    .map((fileId) => store.uploads.get(fileId))
    .filter((upload): upload is StoredUpload => Boolean(upload));
  if (uploads.length !== group.file_ids.length) {
    return httpError(410, "A source PDF is no longer available.");
  }
  // 跨实例场景：水合恢复的 upload 记录不含 bytes，从 Upstash 按需读取。
  for (const upload of uploads) {
    await ensureUploadBytes(upload);
  }

  // 阶段2 粒度：每文件一页（前端 pdf.js 分页提取留部署阶段）。
  const pageSets: PageText[][] = uploads.map((upload) => {
    const text = extractTextFromUpload(upload);
    return [{ page_number: 1, text }];
  });

  let preview: PatientSplitPreview;
  try {
    preview = buildBatchPreview(group.file_ids, pageSets);
  } catch {
    return httpError(422, "The source PDF can no longer be read safely.");
  }

  // 源身份变更检测：确认前重新检测出的患者集合必须与创建时一致。
  const previewIds = new Set(preview.patients.map((slot) => slot.patient_id));
  const groupIds = new Set(group.patients.map((item) => String(item["patient_id"])));
  if (
    previewIds.size !== groupIds.size ||
    [...previewIds].some((id) => !groupIds.has(id))
  ) {
    return httpError(409, "Source identities changed; upload the PDF again.");
  }

  const validation = validateGroupConfirmation(group, preview, payload);
  if (validation.status !== 200 || !validation.assignments || !validation.texts) {
    return validation;
  }
  const assignments = validation.assignments;
  const patientTexts = validation.texts;

  // 指纹 + 两次解读上限。
  const fingerprints = new Map<string, string>();
  for (const [patientId, text] of patientTexts) {
    fingerprints.set(patientId, confirmedTextFingerprint(text));
  }
  for (const fingerprint of fingerprints.values()) {
    if (countPriorTasks(store, fingerprint) >= 2) {
      return httpError(403, "One confirmed patient report already reached the two-analysis limit.");
    }
  }

  const freeDirect = isTestEmail(group.email);
  const nowMs = Date.now();
  const confirmedByPatientId = new Map((payload.patients ?? []).map((p) => [p.patient_id, p]));
  const originalByPatientId = new Map(
    group.patients.map((item) => [String(item["patient_id"]), item as Record<string, unknown>]),
  );
  const recoveries = new Map<string, { report_id: string; access_code: string; task_id: string }>();

  for (const patientId of assignments.keys()) {
    const confirmed = confirmedByPatientId.get(patientId);
    const original = originalByPatientId.get(patientId) ?? {};
    const taskId = randomUUID();
    let reportId = newReportId();
    while (store.reports.has(reportId)) reportId = newReportId();
    const accessCode = newAccessCode();
    const patientName = String(
      (confirmed?.patient_name ?? original["patient_name"] ?? "") || "",
    )
      .trim() || null;
    const patientMrn = String(
      (confirmed?.patient_mrn ?? original["patient_mrn"] ?? "") || "",
    )
      .trim()
      .toUpperCase() || null;
    const fingerprint = fingerprints.get(patientId)!;
    const prior = findPriorTask(store, fingerprint);
    const pageNumbers = [...(assignments.get(patientId) ?? [])];

    const task: TaskRecord = {
      task_id: taskId,
      report_id: reportId,
      file_ids: [...group.file_ids],
      created_at: nowMs,
      updated_at: nowMs,
      email: group.email,
      chief_complaint: group.chief_complaint,
      language: (group.language === "en" ? "en" : "zh") as "zh" | "en",
      status: freeDirect ? "queued" : "pending_payment",
      current_step: freeDirect ? "queued" : "awaiting_payment",
      progress: 0,
      error: null,
      error_status: 0,
      preview: null,
      result: null,
      fingerprint,
      prior_task_id: prior ? prior.task_id : null,
      group_id: group.group_id,
      patient_id: patientId,
      patient_name: patientName,
      patient_mrn: patientMrn,
      source_page_numbers: pageNumbers,
    };
    const report: ReportRecord = {
      report_id: reportId,
      task_id: taskId,
      file_ids: [...group.file_ids],
      access_code: accessCode,
      access_code_consumed: false,
      created_at: nowMs,
      expires_at: nowMs + RESULT_TTL_SECONDS * 1000,
      paid_order_id: null,
      paid_at: null,
      owner_user_id: session.user_id ?? null,
      pending_email: group.email ?? null,
    };

    store.tasks.set(taskId, task);
    store.reports.set(reportId, report);
    if (!session.report_ids.includes(reportId)) session.report_ids.push(reportId);
    group.report_ids.push(reportId);

    original["patient_name"] = patientName;
    original["patient_mrn"] = patientMrn;
    original["page_numbers"] = pageNumbers;
    original["page_count"] = pageNumbers.length;
    original["needs_confirmation"] = false;
    original["confirmed"] = true;

    recoveries.set(patientId, { report_id: reportId, access_code: accessCode, task_id: taskId });
  }

  group.status = freeDirect ? "processing" : "pending_payment";
  group.confirmed_at = nowMs;
  group.updated_at = nowMs;
  group.expires_at = nowMs + RESULT_TTL_SECONDS * 1000;
  store.groups.set(group.group_id, group);

  for (const fileId of group.file_ids) {
    const upload = store.uploads.get(fileId);
    if (upload) {
      upload.status = freeDirect ? "analyzing" : "pending_payment";
      upload.multi_group_id = group.group_id;
    }
  }

  const responseFor = (patientId: string): Record<string, unknown> => {
    const recovery = recoveries.get(patientId)!;
    const task = store.tasks.get(recovery.task_id)!;
    return { ...taskPublic(task), ...recovery };
  };

  if (!freeDirect) {
    return {
      status: 202,
      body: { ...groupPublic(group), reports: [...assignments.keys()].map(responseFor) },
    };
  }

  if (wait) {
    for (const patientId of assignments.keys()) {
      const task = store.tasks.get(recoveries.get(patientId)!.task_id)!;
      await finalizeTaskWithText(task, patientTexts.get(patientId)!);
    }
    const currentGroup = store.groups.get(group.group_id)!;
    return {
      status: 200,
      body: { ...groupPublic(currentGroup), reports: [...assignments.keys()].map(responseFor) },
    };
  }

  for (const patientId of assignments.keys()) {
    const task = store.tasks.get(recoveries.get(patientId)!.task_id)!;
    void finalizeTaskWithText(task, patientTexts.get(patientId)!).catch(() => {
      /* finalizeTaskWithText 内部已捕获并写入 task.error */
    });
  }
  return {
    status: 202,
    body: { ...groupPublic(group), reports: [...assignments.keys()].map(responseFor) },
  };
}
