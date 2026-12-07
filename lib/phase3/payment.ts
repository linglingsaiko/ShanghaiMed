// ===========================================================================
// MediMatch 阶段3 迁移：PayPal 支付模块（解锁完整报告）
// ===========================================================================
//
// 把后端 api/main.py 的支付三路由迁移到本地 TS 逻辑，让前端彻底脱离 Railway 转发：
//   GET  /api/pay/config
//   POST /api/pay/orders
//   POST /api/pay/capture
//
// 忠实对齐后端语义，重点：
//   - 防重复扣款（创建订单前/后双重检查 + 每报告互斥锁 + PayPal 幂等键）
//   - 支付订单与 report / task / file 四者匹配校验
//   - report 归属（session）校验
//   - 状态机：pending_payment → queued → processing → completed
//
// 存储：进程内 Map（getStore().paymentOrders）。Upstash Redis 的 durable 持久化
// 留部署阶段统一引入，届时把 paymentOrders 换成 Redis 适配层，对外函数签名不变。
//
// PayPal API 用全局 fetch（HTTPS，api-m.paypal.com / api-m.sandbox.paypal.com），
// 凭证读环境变量 PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET / PAYPAL_MERCHANT_ID /
// PAYPAL_ENV / PAYPAL_PRICE_USD。凭证缺失返回 503，不抛未捕获异常。
// ---------------------------------------------------------------------------

import {
  iso,
  findSession,
  getStore,
  executeTask,
  sessionOwnsReport,
} from "./orchestrator";
import type {
  PaymentOrder,
  ReportRecord,
  SessionRecord,
  StoredUpload,
  TaskRecord,
} from "./orchestrator";

// ---------------------------------------------------------------------------
// 常量（对齐后端 main.py）
// ---------------------------------------------------------------------------
const PAID_RESULT_TTL_MS = 180 * 24 * 3600 * 1000; // 后端 PAID_RESULT_TTL_SECONDS（180 天）

// ---------------------------------------------------------------------------
// 支付错误（对齐后端 HTTPException）
// ---------------------------------------------------------------------------
export class PaymentHttpError extends Error {
  status: number;
  body: Record<string, unknown>;
  constructor(status: number, detail: string | Record<string, unknown>) {
    super(typeof detail === "string" ? detail : JSON.stringify(detail));
    this.name = "PaymentHttpError";
    this.status = status;
    this.body = { detail };
  }
}

export interface PaymentOutcome {
  status: number;
  body: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// 环境变量读取（懒读取，便于自测注入）
// ---------------------------------------------------------------------------
function env(name: string, fallback = ""): string {
  const value = process.env[name];
  return value === undefined || value === null ? fallback : value;
}

function paypalPriceUsd(): string {
  const value = env("PAYPAL_PRICE_USD", "9.90").trim();
  return value || "9.90";
}

function paypalEnvName(): string {
  const value = env("PAYPAL_ENV", "sandbox").trim();
  return value || "sandbox";
}

function paypalBase(): string {
  return paypalEnvName().toLowerCase() === "live"
    ? "https://api-m.paypal.com"
    : "https://api-m.sandbox.paypal.com";
}

function paypalCredentials(): { clientId: string; clientSecret: string } {
  const clientId = env("PAYPAL_CLIENT_ID").trim();
  const clientSecret = env("PAYPAL_CLIENT_SECRET").trim();
  if (!clientId || !clientSecret) {
    throw new PaymentHttpError(
      503,
      "Payment is not configured yet. Set PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET.",
    );
  }
  return { clientId, clientSecret };
}

function paypalMerchantId(): string {
  const merchantId = env("PAYPAL_MERCHANT_ID").trim();
  if (!merchantId) {
    throw new PaymentHttpError(503, "Payment is not configured yet. Set PAYPAL_MERCHANT_ID.");
  }
  return merchantId;
}

// ---------------------------------------------------------------------------
// PayPal 客户端（fetch；网络异常统一转 502，不抛未捕获异常）
// ---------------------------------------------------------------------------
async function paypalFetch(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(`${paypalBase()}${path}`, init);
  } catch {
    throw new PaymentHttpError(502, "Payment provider request failed.");
  }
}

async function paypalAccessToken(): Promise<string> {
  const { clientId, clientSecret } = paypalCredentials();
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const response = await paypalFetch("/v1/oauth2/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (response.status !== 200) {
    throw new PaymentHttpError(502, "Payment provider authentication failed.");
  }
  const payload = (await response.json()) as { access_token?: string };
  if (!payload.access_token) {
    throw new PaymentHttpError(502, "Payment provider authentication failed.");
  }
  return payload.access_token;
}

async function paypalCreateOrder(token: string, taskId: string): Promise<Record<string, unknown>> {
  const response = await paypalFetch("/v2/checkout/orders", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [
        {
          amount: { currency_code: "USD", value: paypalPriceUsd() },
          payee: { merchant_id: paypalMerchantId() },
          description: "ShanghaiMed full medical report",
          custom_id: taskId,
        },
      ],
    }),
  });
  if (response.status !== 201) {
    throw new PaymentHttpError(502, { message: "Failed to create PayPal order." });
  }
  return (await response.json()) as Record<string, unknown>;
}

async function paypalCaptureOrder(token: string, orderId: string): Promise<Record<string, unknown>> {
  const response = await paypalFetch(`/v2/checkout/orders/${orderId}/capture`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      // 稳定的幂等键：进程崩溃后重试也不会二次扣款。
      "PayPal-Request-Id": `medimatch-capture-${orderId}`,
    },
    body: "{}",
  });
  if (response.status === 200 || response.status === 201) {
    return (await response.json()) as Record<string, unknown>;
  }
  let issue: string | null = null;
  try {
    const body = (await response.json()) as Record<string, unknown>;
    const details = Array.isArray(body.details) ? body.details : [];
    const first = (details[0] as Record<string, unknown> | undefined) ?? {};
    issue =
      (typeof first.issue === "string" && first.issue) ||
      (typeof body.message === "string" && body.message) ||
      null;
  } catch {
    // 忽略解析失败，回落 UNKNOWN。
  }
  throw new PaymentHttpError(402, {
    message: "Payment capture failed.",
    issue: issue || "UNKNOWN",
  });
}

async function paypalGetOrder(token: string, orderId: string): Promise<Record<string, unknown>> {
  const response = await paypalFetch(`/v2/checkout/orders/${orderId}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.status !== 200) {
    throw new PaymentHttpError(502, "Payment order status could not be confirmed.");
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new PaymentHttpError(502, "Payment provider returned an invalid order.");
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new PaymentHttpError(502, "Payment provider returned an invalid order.");
  }
  return payload as Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// 金额匹配（对齐后端 _money_matches 的 Decimal 语义）
// ---------------------------------------------------------------------------
function moneyMatches(actual: unknown, expected: string): boolean {
  if (actual === null || actual === undefined) return false;
  if (typeof actual === "object" || typeof actual === "boolean") return false;
  try {
    return Number(String(actual)) === Number(expected);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// 捕获契约校验（对齐后端 _verify_capture，每个必需字段都强制）
// ---------------------------------------------------------------------------
function verifyCapture(
  order: Record<string, unknown>,
  taskId: string,
  orderId: string,
  expectedAmount: string,
  expectedCurrency: string,
  expectedMerchantId: string,
): void {
  if (order.status !== "COMPLETED") {
    throw new PaymentHttpError(402, "Payment is not completed.");
  }
  if (order.id !== orderId) {
    throw new PaymentHttpError(400, "Payment order ID mismatch.");
  }
  const units = order.purchase_units;
  if (!Array.isArray(units) || units.length !== 1 || typeof units[0] !== "object" || units[0] === null) {
    throw new PaymentHttpError(400, "Payment order does not match this report.");
  }
  const unit = units[0] as Record<string, unknown>;
  if (unit.custom_id !== taskId) {
    throw new PaymentHttpError(400, "Order does not match this file.");
  }
  const payee = unit.payee as Record<string, unknown> | undefined;
  if (typeof payee !== "object" || payee === null || payee.merchant_id !== expectedMerchantId) {
    throw new PaymentHttpError(402, "Payment recipient mismatch.");
  }
  const unitAmount = unit.amount as Record<string, unknown> | undefined;
  if (
    typeof unitAmount !== "object" ||
    unitAmount === null ||
    unitAmount.currency_code !== expectedCurrency ||
    !moneyMatches(unitAmount.value, expectedAmount)
  ) {
    throw new PaymentHttpError(402, "Payment amount mismatch.");
  }
  const payments = unit.payments as Record<string, unknown> | undefined;
  const captures = typeof payments === "object" && payments !== null ? payments.captures : null;
  if (!Array.isArray(captures) || captures.length !== 1 || typeof captures[0] !== "object" || captures[0] === null) {
    throw new PaymentHttpError(402, "No unique payment capture found for this order.");
  }
  const capture = captures[0] as Record<string, unknown>;
  if (!String(capture.id ?? "").trim() || capture.status !== "COMPLETED") {
    throw new PaymentHttpError(402, "Payment capture is not completed.");
  }
  const amount = capture.amount as Record<string, unknown> | undefined;
  if (
    typeof amount !== "object" ||
    amount === null ||
    amount.currency_code !== expectedCurrency ||
    !moneyMatches(amount.value, expectedAmount)
  ) {
    throw new PaymentHttpError(402, "Payment amount mismatch.");
  }
}

// ---------------------------------------------------------------------------
// 通知（阶段1 无邮件/飞书投递基础设施，纯占位；对齐后端 side-channel 语义）
// ---------------------------------------------------------------------------
function paymentNotificationEmail(task: TaskRecord, report: ReportRecord): string {
  const store = getStore();
  const user = report.owner_user_id ? store.users.get(report.owner_user_id) : undefined;
  return user?.email || task.email || report.pending_email || "unavailable";
}

interface FailureNotificationFields {
  failureType: string;
  reportId: string;
  orderId: string | null;
  taskId: string;
  email: string;
  error: unknown;
}

function schedulePaymentFailureNotification(_fields: FailureNotificationFields): void {
  // 部署阶段接入：飞书/邮件支付失败告警（对齐 _schedule_payment_failure_notification）。
  // 阶段1 为 no-op，绝不影响支付主链路。
}

/**
 * 把订单置为 review_required 并尽力持久化（对齐后端 capture 异常路径的 set_durable +
 * side-channel 告警）。持久化本身失败仅记录——"capturing" 状态同样 fail-closed，
 * 会阻塞任何替代订单，因此不会放行二次支付。
 */
async function markOrderReviewRequired(
  orderId: string,
  notify: { reportId: string; taskId: string; email: string; error: unknown },
): Promise<void> {
  const store = getStore();
  const currentOrder = store.paymentOrders.get(orderId);
  if (currentOrder) {
    currentOrder.status = "review_required";
    currentOrder.capture_started_at = null;
    try {
      await store.paymentOrders.setDurable(orderId, currentOrder);
    } catch (persistErr) {
      console.error("Could not persist review_required for order", orderId, persistErr);
    }
  }
  schedulePaymentFailureNotification({
    failureType: "capture_state_persistence_failed",
    reportId: notify.reportId,
    orderId,
    taskId: notify.taskId,
    email: notify.email,
    error: notify.error,
  });
}

// ---------------------------------------------------------------------------
// 访问控制 / 归属校验（对齐后端 _payment_report_locked / _capture_context_locked）
// ---------------------------------------------------------------------------
function reportForTask(taskId: string): ReportRecord | undefined {
  const store = getStore();
  for (const report of store.reports.values()) {
    if (report.task_id === taskId) return report;
  }
  return undefined;
}

function patientMetadata(task: TaskRecord): Record<string, unknown> {
  if (!task.group_id) return {};
  return {
    group_id: task.group_id,
    patient_id: task.patient_id,
    patient_name: task.patient_name,
    patient_mrn: task.patient_mrn,
    source_page_numbers: task.source_page_numbers ? [...task.source_page_numbers] : [],
  };
}

function paymentReportLocked(
  fileId: string,
  reportId: string | null,
  session: SessionRecord | null,
): { task: TaskRecord; report: ReportRecord } {
  const store = getStore();
  const record = store.uploads.get(fileId);
  let report: ReportRecord | undefined;
  let task: TaskRecord | undefined;
  if (reportId) {
    report = store.reports.get(reportId.trim());
    task = report ? store.tasks.get(report.task_id) : undefined;
  } else {
    if (record && record.multi_group_id) {
      throw new PaymentHttpError(422, "report_id is required because this PDF produced multiple reports.");
    }
    task = record && record.analysis_task_id ? store.tasks.get(record.analysis_task_id) : undefined;
    report = task ? reportForTask(task.task_id) : undefined;
  }
  if (
    !record ||
    !task ||
    !report ||
    !report.file_ids.includes(fileId) ||
    !sessionOwnsReport(session, report.report_id)
  ) {
    throw new PaymentHttpError(404, "Report not found.");
  }
  return { task, report };
}

function captureContextLocked(
  fileId: string,
  orderId: string,
  reportId: string | null,
  session: SessionRecord | null,
): { task: TaskRecord; report: ReportRecord; paymentOrder: PaymentOrder } {
  const store = getStore();
  const { task, report } = paymentReportLocked(fileId, reportId, session);
  const paymentOrder = store.paymentOrders.get(orderId);
  if (
    !paymentOrder ||
    paymentOrder.report_id !== report.report_id ||
    paymentOrder.task_id !== task.task_id ||
    paymentOrder.file_id !== fileId
  ) {
    throw new PaymentHttpError(409, "Payment order does not match this report.");
  }
  const now = Date.now();
  if (report.expires_at <= now || paymentOrder.expires_at <= now) {
    throw new PaymentHttpError(410, "The analysis result or payment session has expired.");
  }
  if (
    task.status !== "pending_payment" &&
    task.status !== "queued" &&
    task.status !== "processing" &&
    task.status !== "completed" &&
    task.status !== "failed"
  ) {
    throw new PaymentHttpError(409, "This task state cannot accept or reconcile payment.");
  }
  return { task, report, paymentOrder };
}

function hasActivePayment(reportId: string, now: number): boolean {
  const store = getStore();
  for (const item of store.paymentOrders.values()) {
    if (
      item.report_id === reportId &&
      (item.status === "capturing" || item.status === "review_required" || item.status === "captured") &&
      item.expires_at > now
    ) {
      return true;
    }
  }
  return false;
}

function orderInUseByOtherReport(orderId: string, reportId: string): boolean {
  const store = getStore();
  for (const item of store.reports.values()) {
    if (item.paid_order_id === orderId && item.report_id !== reportId) return true;
  }
  return false;
}

function findApproveUrl(order: Record<string, unknown>): string | null {
  const links = Array.isArray(order.links) ? order.links : [];
  for (const link of links) {
    const item = link as Record<string, unknown>;
    if (item.rel === "payer-action" || item.rel === "approve") {
      return typeof item.href === "string" ? item.href : null;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// 每报告互斥锁（对齐后端 _payment_locks，关闭并发 capture 竞态）
// ---------------------------------------------------------------------------
async function withReportLock<T>(reportId: string, fn: () => Promise<T>): Promise<T> {
  const store = getStore();
  const prev = store.paymentLocks.get(reportId) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  store.paymentLocks.set(reportId, run.then(() => undefined, () => undefined));
  return run;
}

// ---------------------------------------------------------------------------
// 支付成功响应（对齐后端 _payment_success / _payment_response）
// ---------------------------------------------------------------------------
function paymentSuccess(
  task: TaskRecord,
  report: ReportRecord,
  fileId: string,
  orderId: string,
): Record<string, unknown> {
  const response: Record<string, unknown> = {
    file_id: fileId,
    task_id: task.task_id,
    report_id: report.report_id,
    payment_verified: true,
    payment_mode: "paypal",
    order_id: orderId,
    status: task.status,
    current_step: task.current_step,
    ...patientMetadata(task),
  };
  if (task.status === "completed") {
    if (!task.result || !task.result.report_v3) {
      throw new PaymentHttpError(409, "The report is not ready yet.");
    }
    response.full_report = task.result.report_v3;
    response.generated_at = iso(task.updated_at);
  } else {
    response.analysis_pending = task.status !== "failed";
    response.analysis_retry_available = task.status === "failed";
    response.message =
      task.status === "failed"
        ? "Payment verified. Analysis failed and can be retried without another payment."
        : "Payment verified. Analysis has been queued; poll the report status.";
  }
  return response;
}

function paymentResponse(
  task: TaskRecord,
  report: ReportRecord,
  fileId: string,
  orderId: string,
): PaymentOutcome {
  const content = paymentSuccess(task, report, fileId, orderId);
  if (task.status === "completed") return { status: 200, body: content };
  return { status: 202, body: content };
}

// ---------------------------------------------------------------------------
// 付费后调度（对齐后端 _ensure_paid_analysis_scheduled_locked /
// _schedule_paid_report_email_locked）
// ---------------------------------------------------------------------------
function dispatchPaidAnalysis(task: TaskRecord): void {
  const store = getStore();
  try {
    if (task.group_id) {
      // 多患者分组：单患者文本在 confirm 时未持久化（前端 pdf.js 分页拆分留部署阶段）。
      // 付费后无法原地重建该患者页文本，任务保持 queued，待分页持久化补齐后派发。
      return;
    }
    const uploads = task.file_ids
      .map((id) => store.uploads.get(id))
      .filter((upload): upload is StoredUpload => Boolean(upload));
    // 对齐后端 _schedule_analysis：后台派发。响应先以 queued 返回，分析在下一事件循环执行，
    // 绝不阻塞/延迟支付核验结果的返回（更不会因此把已核验的支付回滚成二次支付）。
    setTimeout(() => {
      void executeTask(task, uploads).catch(() => {
        // executeTask 内部已捕获并写入 task.error。
      });
    }, 0);
  } catch {
    // 绝不让已核验的支付变成二次支付。
  }
}

function ensurePaidAnalysisScheduledLocked(task: TaskRecord, report: ReportRecord): TaskRecord {
  const store = getStore();
  if (
    report.task_id !== task.task_id ||
    !report.paid_order_id ||
    (task.status !== "pending_payment" && task.status !== "queued")
  ) {
    return task;
  }
  let current = task;
  if (task.status === "pending_payment") {
    current = {
      ...task,
      status: "queued",
      current_step: "queued_after_payment",
      progress: 0,
      error: null,
      updated_at: Date.now(),
    };
    store.tasks.set(task.task_id, current);
  }
  if (current.group_id) {
    const group = store.groups.get(current.group_id);
    if (group) {
      group.status = "processing";
      group.updated_at = Date.now();
    }
  }
  dispatchPaidAnalysis(current);
  return current;
}

function schedulePaidReportEmailLocked(_task: TaskRecord, _report: ReportRecord): void {
  // 付费完整报告邮件发送：阶段1 无邮件投递基础设施，留部署阶段接入。
  // 对齐 _schedule_paid_report_email_locked 的 at-most-once 语义
  //（full_report_email_scheduled_at 一次性声明）。
}

// ---------------------------------------------------------------------------
// GET /api/pay/config
// ---------------------------------------------------------------------------
export function payConfig(): PaymentOutcome {
  const clientId = env("PAYPAL_CLIENT_ID").trim();
  const merchantId = env("PAYPAL_MERCHANT_ID").trim();
  return {
    status: 200,
    body: {
      enabled: Boolean(clientId && merchantId),
      client_id: clientId || null,
      env: paypalEnvName(),
      amount: paypalPriceUsd(),
      currency: "USD",
    },
  };
}

// ---------------------------------------------------------------------------
// POST /api/pay/orders
// ---------------------------------------------------------------------------
export interface CreatePaymentOrderParams {
  file_id: string;
  report_id?: string | null;
  cookieToken: string | null;
}

async function createPaymentOrderInner(params: CreatePaymentOrderParams): Promise<PaymentOutcome> {
  paypalMerchantId(); // 503 if missing
  const fileId = params.file_id.trim();
  const session = findSession(params.cookieToken);
  const store = getStore();

  // 第一次检查（对齐后端 provider I/O 前的双重检查第一段）。
  let task: TaskRecord;
  let report: ReportRecord;
  {
    const resolved = paymentReportLocked(fileId, params.report_id ?? null, session);
    task = resolved.task;
    report = resolved.report;
    const now = Date.now();
    if (report.expires_at <= now) {
      throw new PaymentHttpError(410, "The analysis result has expired.");
    }
    if (report.paid_order_id) {
      throw new PaymentHttpError(409, "This report is already unlocked.");
    }
    if (task.status !== "pending_payment" && task.status !== "completed") {
      throw new PaymentHttpError(
        409,
        "Payment is available only before analysis or for a completed legacy preview.",
      );
    }
    if (hasActivePayment(report.report_id, now)) {
      throw new PaymentHttpError(409, "A payment for this report is already being verified.");
    }
  }
  const taskId = task.task_id;
  const reportId = report.report_id;
  const notificationEmail = paymentNotificationEmail(task, report);

  // provider I/O：创建持久绑定订单。
  let orderId = "";
  let order: Record<string, unknown>;
  try {
    const token = await paypalAccessToken();
    order = await paypalCreateOrder(token, taskId);
    orderId = String(order.id ?? "").trim();
    if (!orderId || orderId.length > 64) {
      throw new PaymentHttpError(502, "Payment provider returned an invalid order.");
    }
  } catch (err) {
    schedulePaymentFailureNotification({
      failureType: "create_order_failed",
      reportId,
      orderId: orderId || null,
      taskId,
      email: notificationEmail,
      error: err,
    });
    throw err;
  }

  // 第二次检查（对齐后端 provider I/O 后、落库前的并发创建竞态关闭）。
  const now = Date.now();
  if (store.paymentOrders.has(orderId)) {
    const duplicate = new PaymentHttpError(502, "Payment provider returned a duplicate order.");
    schedulePaymentFailureNotification({
      failureType: "create_order_failed",
      reportId,
      orderId,
      taskId,
      email: notificationEmail,
      error: duplicate,
    });
    throw duplicate;
  }
  const currentReport = store.reports.get(reportId);
  const currentTask = store.tasks.get(taskId);
  if (!currentReport || currentReport.paid_order_id) {
    throw new PaymentHttpError(409, "This report is already unlocked or expired.");
  }
  if (!currentTask || (currentTask.status !== "pending_payment" && currentTask.status !== "completed")) {
    throw new PaymentHttpError(409, "The report state changed; payment is unavailable.");
  }
  if (currentReport.expires_at <= now) {
    throw new PaymentHttpError(410, "The analysis result has expired.");
  }
  if (hasActivePayment(reportId, now)) {
    throw new PaymentHttpError(409, "A payment for this report is already being verified.");
  }

  const paymentOrder: PaymentOrder = {
    order_id: orderId,
    report_id: reportId,
    task_id: taskId,
    file_id: fileId,
    amount: paypalPriceUsd(),
    currency: "USD",
    created_at: now,
    expires_at: currentReport.expires_at,
    status: "created",
    capture_started_at: null,
    captured_at: null,
  };
  // 安全关键：订单落库必须先持久化成功（对齐 _payment_orders.set_durable），否则冷启动
  // 丢单会导致用户付款后找不到订单。失败转 503。
  try {
    await store.paymentOrders.setDurable(orderId, paymentOrder);
  } catch (err) {
    schedulePaymentFailureNotification({
      failureType: "order_persistence_failed",
      reportId,
      orderId,
      taskId,
      email: notificationEmail,
      error: err,
    });
    throw new PaymentHttpError(503, "Payment order could not be saved. Please try again.");
  }

  return {
    status: 200,
    body: {
      order_id: orderId,
      report_id: reportId,
      amount: paypalPriceUsd(),
      currency: "USD",
      approve_url: findApproveUrl(order),
      env: paypalEnvName(),
      ...patientMetadata(task),
    },
  };
}

// ---------------------------------------------------------------------------
// POST /api/pay/capture
// ---------------------------------------------------------------------------
export interface CapturePaymentParams {
  order_id: string;
  file_id: string;
  report_id?: string | null;
  cookieToken: string | null;
}

async function capturePaymentInner(params: CapturePaymentParams): Promise<PaymentOutcome> {
  paypalMerchantId(); // 503 if missing
  const fileId = params.file_id.trim();
  const orderId = params.order_id.trim();
  const session = findSession(params.cookieToken);
  const store = getStore();

  let task: TaskRecord;
  let report: ReportRecord;
  let notificationEmail: string;
  {
    const resolved = captureContextLocked(fileId, orderId, params.report_id ?? null, session);
    task = resolved.task;
    report = resolved.report;
    notificationEmail = paymentNotificationEmail(task, report);
    if (report.paid_order_id) {
      if (report.paid_order_id === orderId) {
        const scheduled = ensurePaidAnalysisScheduledLocked(task, report);
        schedulePaidReportEmailLocked(scheduled, report);
        return paymentResponse(scheduled, report, fileId, orderId);
      }
      throw new PaymentHttpError(409, "Report was unlocked with another order.");
    }
    if (task.status !== "pending_payment" && task.status !== "completed") {
      throw new PaymentHttpError(409, "This task cannot accept an initial payment.");
    }
    if (orderInUseByOtherReport(orderId, report.report_id)) {
      throw new PaymentHttpError(409, "Payment order is already in use.");
    }
  }

  return withReportLock(report.report_id, async () => {
    // 锁内重解析（对齐后端 per-report lock 内的第二次 _capture_context_locked）。
    let paymentOrder: PaymentOrder;
    let getFirst = false;
    {
      const resolved = captureContextLocked(fileId, orderId, params.report_id ?? null, session);
      task = resolved.task;
      report = resolved.report;
      paymentOrder = resolved.paymentOrder;
      if (report.paid_order_id) {
        if (report.paid_order_id === orderId) {
          const scheduled = ensurePaidAnalysisScheduledLocked(task, report);
          schedulePaidReportEmailLocked(scheduled, report);
          return paymentResponse(scheduled, report, fileId, orderId);
        }
        throw new PaymentHttpError(409, "Report was unlocked with another order.");
      }
      if (task.status !== "pending_payment" && task.status !== "completed") {
        throw new PaymentHttpError(409, "This task cannot accept an initial payment.");
      }
      getFirst =
        paymentOrder.status === "capturing" ||
        paymentOrder.status === "review_required" ||
        paymentOrder.status === "captured";
      if (
        paymentOrder.status !== "created" &&
        paymentOrder.status !== "capturing" &&
        paymentOrder.status !== "review_required" &&
        paymentOrder.status !== "captured"
      ) {
        throw new PaymentHttpError(409, "Payment order requires manual review.");
      }
      if (!getFirst) {
        paymentOrder.status = "capturing";
        paymentOrder.capture_started_at = Date.now();
        // 安全关键：capture 前状态必须先持久化成功（对齐 _payment_orders.set_durable），
        // 否则进程在 provider I/O 前崩溃会导致已扣款但本地无记录。失败 503，不做任何 capture。
        try {
          await store.paymentOrders.setDurable(orderId, paymentOrder);
        } catch (err) {
          schedulePaymentFailureNotification({
            failureType: "capture_state_persistence_failed",
            reportId: report.report_id,
            orderId,
            taskId: task.task_id,
            email: notificationEmail,
            error: err,
          });
          throw new PaymentHttpError(503, "Payment state is temporarily unavailable. No capture was attempted.");
        }
      }
    }
    const taskId = task.task_id;
    const reportId = report.report_id;

    // provider I/O：capture（若需要）+ 权威 GET 对账。
    try {
      const token = await paypalAccessToken();
      if (!getFirst) {
        // capture 响应可能稀疏，绝不用作支付凭证；仅后续完整 GET 才是凭证。
        await paypalCaptureOrder(token, orderId);
      }
      const providerOrder = await paypalGetOrder(token, orderId);
      verifyCapture(
        providerOrder,
        taskId,
        orderId,
        paymentOrder.amount,
        paymentOrder.currency,
        paypalMerchantId(),
      );
    } catch (err) {
      // 一旦 capture 可能已到达 PayPal，超时也是不确定的财务结果；绝不重开订单创建。
      let reviewRequired = false;
      const currentOrder = store.paymentOrders.get(orderId);
      if (currentOrder && currentOrder.status === "capturing") {
        currentOrder.status = "review_required";
        currentOrder.capture_started_at = null;
        try {
          await store.paymentOrders.setDurable(orderId, currentOrder);
        } catch (persistErr) {
          // 最后的持久状态仍是 "capturing"（同样 fail-closed，阻塞替代订单）。
          console.error("Could not persist review_required for order", orderId, persistErr);
        }
      }
      reviewRequired = Boolean(currentOrder && currentOrder.status === "review_required");
      schedulePaymentFailureNotification({
        failureType: reviewRequired ? "review_required" : "capture_failed",
        reportId,
        orderId,
        taskId,
        email: notificationEmail,
        error: err,
      });
      throw err;
    }

    // 授权发生在 provider I/O 前；钱已扣后不再要求浏览器会话保持登录。
    // provider I/O 后、落库前的再校验（对齐后端 provider I/O 后的再校验块）。
    const currentTask = store.tasks.get(taskId);
    const currentReport = store.reports.get(reportId);
    const currentOrder = store.paymentOrders.get(orderId);
    if (
      !currentTask ||
      !currentReport ||
      !currentOrder ||
      currentReport.task_id !== taskId ||
      currentOrder.report_id !== currentReport.report_id ||
      currentOrder.task_id !== taskId ||
      currentOrder.file_id !== fileId ||
      !currentReport.file_ids.includes(fileId)
    ) {
      throw new PaymentHttpError(409, "Payment state changed during capture.");
    }
    task = currentTask;
    report = currentReport;
    paymentOrder = currentOrder;
    if (report.paid_order_id) {
      if (report.paid_order_id === orderId) {
        const scheduled = ensurePaidAnalysisScheduledLocked(task, report);
        schedulePaidReportEmailLocked(scheduled, report);
        return paymentResponse(scheduled, report, fileId, orderId);
      }
      throw new PaymentHttpError(409, "Report was unlocked with another order.");
    }
    if (orderInUseByOtherReport(orderId, report.report_id)) {
      throw new PaymentHttpError(409, "Payment order is already in use.");
    }

    const paidAt = Date.now();
    const paidExpiresAt = paidAt + PAID_RESULT_TTL_MS;
    // 先落订单、后落报告（对齐后端：订单先提交，报告写失败可由 GET 对账并在无二次
    // capture 下完成）。进程内 Map 不会失败；Upstash 落库失败→review_required + 202
    // pending 的容错路径留部署阶段接入。
    const capturedOrder: PaymentOrder = {
      ...paymentOrder,
      status: "captured",
      captured_at: paidAt,
      capture_started_at: null,
      expires_at: paidExpiresAt,
    };
    // 安全关键：先落订单、后落报告（对齐后端）。订单写失败 → review_required + 503；
    // 报告写失败 → 订单已落库可 GET 对账，报告置 review_required + 503。绝不回滚成二次支付。
    try {
      await store.paymentOrders.setDurable(orderId, capturedOrder);
    } catch (err) {
      await markOrderReviewRequired(orderId, { reportId, taskId, email: notificationEmail, error: err });
      throw new PaymentHttpError(503, "Payment could not be finalized. Please contact support.");
    }

    const paidReport: ReportRecord = {
      ...report,
      paid_order_id: orderId,
      paid_at: paidAt,
      expires_at: paidExpiresAt,
    };
    try {
      await store.reports.setDurable(reportId, paidReport);
    } catch (err) {
      await markOrderReviewRequired(orderId, { reportId, taskId, email: notificationEmail, error: err });
      throw new PaymentHttpError(503, "Payment could not be finalized. Please contact support.");
    }
    report = paidReport;

    task = ensurePaidAnalysisScheduledLocked(task, report);
    schedulePaidReportEmailLocked(task, report);
    return paymentResponse(task, report, fileId, orderId);
  });
}

// ---------------------------------------------------------------------------
// 公开入口：把内部 PaymentHttpError 转成 { status, body }，其余异常转 500。
// ---------------------------------------------------------------------------
export async function createPaymentOrder(params: CreatePaymentOrderParams): Promise<PaymentOutcome> {
  try {
    return await createPaymentOrderInner(params);
  } catch (err) {
    if (err instanceof PaymentHttpError) return { status: err.status, body: err.body };
    console.error("createPaymentOrder unexpected error:", err);
    return { status: 500, body: { detail: "Payment request failed unexpectedly." } };
  }
}

export async function capturePayment(params: CapturePaymentParams): Promise<PaymentOutcome> {
  try {
    return await capturePaymentInner(params);
  } catch (err) {
    if (err instanceof PaymentHttpError) return { status: err.status, body: err.body };
    console.error("capturePayment unexpected error:", err);
    return { status: 500, body: { detail: "Payment request failed unexpectedly." } };
  }
}
