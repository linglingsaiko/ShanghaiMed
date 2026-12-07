// ===========================================================================
// MediMatch 认证（阶段2 迁移）：邮箱 OTP 登录
// ===========================================================================
//
// 忠实对齐后端 api/main.py 的五个路由 + api/report_security.py 的密码学助手 +
// api/report_mail.py 的邮件投递。OTP 只存盐哈希，会话 cookie 只存随机 bearer token。
//
// 邮件配置从环境变量读取（SMTP_HOST/SMTP_FROM/SMTP_USERNAME/SMTP_PASSWORD/
// SMTP_PORT/SMTP_TIMEOUT_SECONDS + TEST_EMAILS 白名单）。这是本模块唯一的 env 读取点，
// 与 ark-client.ts 读取 ARK_API_KEY 同一模式。邮件实测留部署阶段。
// ---------------------------------------------------------------------------

import {
  createHash,
  pbkdf2Sync,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";

import {
  commitDurable,
  findSession,
  getStore,
  type DurableOperation,
  type ReportRecord,
  type SessionRecord,
} from "./orchestrator";

// ---------------------------------------------------------------------------
// 常量（对齐 api/main.py OTP 常量默认值）
// ---------------------------------------------------------------------------
export const OTP_TTL_SECONDS = 600;
export const OTP_RESEND_SECONDS = 60;
export const OTP_MAX_ATTEMPTS = 5;

const PBKDF2_ITERATIONS = 210_000;
const EMAIL_RE =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export interface EmailOTP {
  email_key: string;
  code_salt: string;
  code_hash: string;
  created_at: number; // 秒（对齐 Python time.time()）
  expires_at: number;
  last_sent_at: number;
  attempts: number;
}

export interface User {
  user_id: string;
  email: string;
  created_at: number; // 秒
}

// ---------------------------------------------------------------------------
// env 读取（本模块唯一 process 引用点）
// ---------------------------------------------------------------------------
function env(name: string, fallback = ""): string {
  const value = process.env[name];
  return value === undefined || value === null ? fallback : value;
}

function nowSeconds(): number {
  return Date.now() / 1000;
}

// ---------------------------------------------------------------------------
// 邮箱规范化 / 密钥 / 掩码（对齐 report_security.py）
// ---------------------------------------------------------------------------
export function normalizeEmail(value: string): string {
  const email = (value || "").trim().toLowerCase();
  if (email.length > 254 || !email || /[\u0000-\u001f\u007f]/.test(email)) {
    throw new Error("Invalid email address.");
  }
  const at = email.indexOf("@");
  const local = at >= 0 ? email.slice(0, at) : "";
  const domain = at >= 0 ? email.slice(at + 1) : "";
  if (at < 0 || local.length > 64 || domain.length > 253 || !EMAIL_RE.test(email)) {
    throw new Error("Invalid email address.");
  }
  return email;
}

export function emailKey(email: string): string {
  return createHash("sha256").update(email, "utf8").digest("hex");
}

export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  const local = at >= 0 ? email.slice(0, at) : email;
  const domain = at >= 0 ? email.slice(at + 1) : "";
  const masked = local.length === 1 ? "*" : `${local[0]}***${local[local.length - 1]}`;
  return `${masked}@${domain}`;
}

export function newOtpCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function hashSecret(secret: string, saltHex?: string): [string, string] {
  const salt = saltHex ? Buffer.from(saltHex, "hex") : randomBytes(16);
  const digest = pbkdf2Sync(secret, salt, PBKDF2_ITERATIONS, 32, "sha256");
  return [salt.toString("hex"), digest.toString("hex")];
}

export function verifySecret(secret: string, saltHex: string, expectedHash: string): boolean {
  try {
    const [, actualHash] = hashSecret(secret, saltHex);
    const actual = Buffer.from(actualHash, "hex");
    const expected = Buffer.from(expectedHash, "hex");
    if (actual.length !== expected.length) return false;
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// TEST_EMAILS 白名单（对齐 _is_test_email）
// ---------------------------------------------------------------------------
export function isTestEmail(email: string | null | undefined): boolean {
  const normalized = (email || "").trim().toLowerCase();
  if (!normalized) return false;
  const allowed = new Set(
    env("TEST_EMAILS")
      .split(",")
      .map((item) => item.trim().toLowerCase())
      .filter((item) => item.length > 0),
  );
  return allowed.has(normalized);
}

// ---------------------------------------------------------------------------
// 滑动窗口限流器（对齐 SlidingWindowRateLimiter，进程内单例）
// ---------------------------------------------------------------------------
export class SlidingWindowRateLimiter {
  private hits = new Map<string, number[]>();

  check(key: string, limit: number, window = 60): number {
    const now = nowSeconds();
    let bucket = this.hits.get(key);
    if (!bucket) {
      bucket = [];
      this.hits.set(key, bucket);
    }
    while (bucket.length && bucket[0] <= now - window) bucket.shift();
    if (bucket.length >= limit) {
      return Math.max(1, Math.ceil(window - (now - bucket[0])));
    }
    bucket.push(now);
    return 0;
  }
}

const rateLimiter = new SlidingWindowRateLimiter();

// ---------------------------------------------------------------------------
// 邮件投递（对齐 report_mail.py 的 Resend 优先 / SMTP 兜底）
// ---------------------------------------------------------------------------
function isResendHost(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  return h === "smtp.resend.com" || h.endsWith(".resend.com");
}

export function emailEnabled(): boolean {
  return Boolean(env("SMTP_HOST").trim() && env("SMTP_FROM").trim());
}

async function sendOtpEmail(recipient: string, code: string): Promise<void> {
  if (!emailEnabled()) {
    throw new Error("SMTP is not configured.");
  }
  const host = env("SMTP_HOST").trim();
  const sender = env("SMTP_FROM").trim();
  const password = env("SMTP_PASSWORD");
  const subject = "Your ShanghaiMed sign-in code";
  const text =
    `Your ShanghaiMed verification code is: ${code}\n\n` +
    "This code expires in 10 minutes and can be used once. " +
    "If you did not request it, you can ignore this email.";

  // HTTPS 优先（Resend API）；云平台常封锁 25/465/587 而放行 443。
  if (isResendHost(host) && password.startsWith("re_")) {
    const timeoutSeconds = Number.parseFloat(env("SMTP_TIMEOUT_SECONDS", "15")) || 15;
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${password}`,
        "Content-Type": "application/json",
        // Resend 边缘（Cloudflare）会拦截默认 UA；自定义 UA 不泄露任何密钥。
        "User-Agent": "MediMatch-OTP/1.0",
      },
      body: JSON.stringify({ from: sender, to: [recipient], subject, text }),
      signal: AbortSignal.timeout(timeoutSeconds * 1000),
    });
    if (resp.status >= 400) {
      throw new Error(`Resend API returned HTTP ${resp.status}.`);
    }
    return;
  }

  // SMTP 直连是 TCP 协议，无法用 fetch 在 serverless 下复现。给出明确错误，
  // 不在 serverless 里静默假装成功；真实 SMTP 兜底留部署阶段（或统一走 Resend）。
  throw new Error(
    "SMTP direct delivery is not supported in serverless; configure Resend (smtp.resend.com) with an API key.",
  );
}

// ---------------------------------------------------------------------------
// 路由层结果类型
// ---------------------------------------------------------------------------
export interface AuthOutcome {
  status: number;
  body: Record<string, unknown>;
  retryAfter?: number;
  sessionToken?: string; // verify 成功后写 cookie
  clearCookie?: boolean; // logout 成功后清 cookie
}

function err(status: number, detail: string): AuthOutcome {
  return { status, body: { detail } };
}

// ---------------------------------------------------------------------------
// GET /api/auth/config
// ---------------------------------------------------------------------------
export function authConfig(): AuthOutcome {
  return {
    status: 200,
    body: { email_enabled: emailEnabled(), otp_ttl_seconds: OTP_TTL_SECONDS },
  };
}

// ---------------------------------------------------------------------------
// POST /api/auth/request
// ---------------------------------------------------------------------------
export async function requestOtp(emailRaw: string): Promise<AuthOutcome> {
  let email: string;
  try {
    email = normalizeEmail(emailRaw);
  } catch {
    return err(422, "Invalid email address.");
  }
  if (!emailEnabled()) {
    return err(503, "Email sign-in is not configured. Use the report ID and access code instead.");
  }

  const key = emailKey(email);
  const rl = rateLimiter.check(`${key}:otp_request`, 5, 3600);
  if (rl) {
    return {
      status: 429,
      body: { detail: "Too many verification requests. Please try again later." },
      retryAfter: rl,
    };
  }

  const now = nowSeconds();
  const code = newOtpCode();
  const [salt, digest] = hashSecret(code);
  const store = getStore();

  const previous = store.otps.get(key);
  if (previous && now - previous.last_sent_at < OTP_RESEND_SECONDS) {
    const wait = Math.max(1, Math.ceil(OTP_RESEND_SECONDS - (now - previous.last_sent_at)));
    return {
      status: 429,
      body: { detail: "Please wait before requesting another code." },
      retryAfter: wait,
    };
  }

  const otp: EmailOTP = {
    email_key: key,
    code_salt: salt,
    code_hash: digest,
    created_at: now,
    expires_at: now + OTP_TTL_SECONDS,
    last_sent_at: now,
    attempts: 0,
  };
  // 安全关键：OTP 必须先持久化成功再投递邮件（对齐后端 _otps.set_durable），否则投递
  // 成功但冷启动丢码会导致用户永远收不到能用的验证码。
  try {
    await store.otps.setDurable(key, otp);
  } catch {
    return err(503, "Email sign-in is temporarily unavailable. Please try again.");
  }

  try {
    await sendOtpEmail(email, code);
  } catch (deliveryErr) {
    // 投递失败：删除刚写入的 OTP，避免留下一个永远收不到的验证码。
    const current = store.otps.get(key);
    if (current && current.code_hash === digest) {
      store.otps.delete(key);
    }
    console.warn(`OTP email delivery failed (${deliveryErr instanceof Error ? deliveryErr.name : "Error"})`);
    return err(502, "The verification email could not be delivered. Please try again later.");
  }

  // 新老用户响应一致，不泄露邮箱是否已注册。
  return {
    status: 200,
    body: {
      status: "accepted",
      message: "If delivery is available, a verification code has been sent.",
    },
  };
}

// ---------------------------------------------------------------------------
// POST /api/auth/verify
// ---------------------------------------------------------------------------
export async function verifyOtp(
  emailRaw: string,
  codeRaw: string,
  cookieToken: string | null,
): Promise<AuthOutcome> {
  let email: string;
  try {
    email = normalizeEmail(emailRaw);
  } catch {
    return err(422, "Invalid email address.");
  }

  const key = emailKey(email);
  const rl = rateLimiter.check(`${key}:otp_verify`, 12, 600);
  if (rl) {
    return {
      status: 429,
      body: { detail: "Too many verification attempts. Please try again later." },
      retryAfter: rl,
    };
  }

  const store = getStore();
  const now = nowSeconds();
  const otp = store.otps.get(key);
  if (!otp || otp.expires_at <= now || otp.attempts >= OTP_MAX_ATTEMPTS) {
    if (otp && otp.expires_at <= now) store.otps.delete(key);
    return err(401, "Invalid or expired verification code.");
  }

  const suppliedCode = (codeRaw || "").trim();
  if (!/^\d+$/.test(suppliedCode) || !verifySecret(suppliedCode, otp.code_salt, otp.code_hash)) {
    otp.attempts += 1;
    if (otp.attempts >= OTP_MAX_ATTEMPTS) store.otps.delete(key);
    else store.otps.set(key, otp);
    return err(401, "Invalid or expired verification code.");
  }

  // 查找 / 创建用户。
  let user = Array.from(store.users.values()).find((item) => item.email === email) ?? null;
  const isNewUser = user === null;
  if (!user) {
    user = { user_id: randomUUID(), email, created_at: now };
  }

  // 会话合并：匿名旧会话的报告并入新用户会话（账户切换不转移他人报告）。
  const oldSession = findSession(cookieToken);
  const newToken = randomUUID();
  const newSession: SessionRecord = {
    token: newToken,
    report_ids: [],
    created_at: Date.now(),
    user_id: user.user_id,
    email: user.email,
  };
  const canMerge = Boolean(
    oldSession &&
      (oldSession.user_id === undefined || oldSession.user_id === null || oldSession.user_id === user.user_id),
  );
  const boundReports: Array<{ id: string; record: ReportRecord }> = [];
  if (canMerge && oldSession) {
    const nowMs = Date.now();
    const merged: string[] = [];
    for (const reportId of oldSession.report_ids) {
      const report = store.reports.get(reportId);
      if (!report) continue;
      if (report.owner_user_id != null && report.owner_user_id !== user.user_id) continue;
      if (!merged.includes(reportId)) merged.push(reportId);
    }
    // 绑定 pending_email == email 的无主报告（换设备邮箱找回报告的核心路径）。
    // 用 candidate 副本而非原地改写 live report，避免提交前污染内存。
    for (const report of store.reports.values()) {
      if (report.expires_at <= nowMs) continue;
      if (report.owner_user_id === user.user_id || (report.owner_user_id == null && report.pending_email === email)) {
        if (report.owner_user_id !== user.user_id || report.pending_email != null) {
          boundReports.push({
            id: report.report_id,
            record: { ...report, owner_user_id: user.user_id, pending_email: null },
          });
        }
        if (!merged.includes(report.report_id)) merged.push(report.report_id);
      }
    }
    newSession.report_ids = merged;
  }

  // 安全关键：跨表事务（先落库、后可见，对齐后端 _commit_durable）。消费 OTP 放最后一个
  // 操作，任一步失败都可安全重试，绝不暴露未持久化的新会话 cookie。
  const operations: DurableOperation[] = [];
  if (isNewUser) {
    operations.push({ store: store.users, action: "set", key: user.user_id, item: user });
  }
  for (const { id, record } of boundReports) {
    operations.push({ store: store.reports, action: "set", key: id, item: record });
  }
  operations.push({ store: store.sessions, action: "set", key: newToken, item: newSession });
  if (oldSession) {
    operations.push({ store: store.sessions, action: "delete", key: oldSession.token });
  }
  operations.push({ store: store.otps, action: "delete", key });

  try {
    await commitDurable(operations);
  } catch {
    return err(503, "Sign-in was not saved. Please retry the verification code.");
  }

  return {
    status: 200,
    body: { authenticated: true, email: maskEmail(email) },
    sessionToken: newToken,
  };
}

// ---------------------------------------------------------------------------
// POST /api/auth/logout
// ---------------------------------------------------------------------------
export async function logout(cookieToken: string | null): Promise<AuthOutcome> {
  const session = findSession(cookieToken);
  if (session) {
    try {
      await getStore().sessions.deleteDurable(session.token);
    } catch {
      return err(503, "Sign-out could not be saved. Please try again.");
    }
  }
  return { status: 200, body: { authenticated: false }, clearCookie: true };
}

// ---------------------------------------------------------------------------
// GET /api/auth/me
// ---------------------------------------------------------------------------
export function authMe(cookieToken: string | null): AuthOutcome {
  const session = findSession(cookieToken);
  let user: User | null = null;
  if (session && session.user_id) {
    user = getStore().users.get(session.user_id) ?? null;
  }
  return {
    status: 200,
    body: {
      authenticated: user !== null,
      email: user ? maskEmail(user.email) : null,
    },
  };
}
