// 火山方舟（Volcano Ark）+ DeepSeek 官方 + Google Gemini 三平台 OpenAI 兼容客户端。
// 密钥只从环境变量读取（ARK_API_KEY / DEEPSEEK_API_KEY / GEMINI_API_KEY），禁止落盘。

const ARK_BASE_URL = process.env.ARK_API_URL || "https://ark.cn-beijing.volces.com/api/v3";
const ARK_API_KEY = process.env.ARK_API_KEY || "";
const DEEPSEEK_BASE_URL = "https://api.deepseek.com";
const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || "";
// Gemini OpenAI 兼容端点：Vercel 海外直连，无跨境问题
const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";

// 三平台路由：gemini 走 Google（海外直连），deepseek 走官方 API，其余走火山方舟。
function providerFor(model: string): { url: string; apiKey: string; label: string } {
  if (model.startsWith("gemini-")) {
    return { url: GEMINI_BASE_URL, apiKey: GEMINI_API_KEY, label: "gemini" };
  }
  if (model.startsWith("deepseek-")) {
    return { url: DEEPSEEK_BASE_URL, apiKey: DEEPSEEK_API_KEY, label: "deepseek" };
  }
  return { url: ARK_BASE_URL, apiKey: ARK_API_KEY, label: "ark" };
}

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string | Array<{ type: string; text?: string; image_url?: { url: string } }>;
};

export type ThinkingLevel = "off" | "low" | "medium" | "high";

export const MODELS = {
  // 火山方舟识别主力：Seed-2.1-turbo（3/15 元每百万 tokens，pro 6/30 的一半价；
  // 同代均衡旗舰，多模态保留，已开通 2026-12-08。回退改回 doubao-seed-2-1-pro-260915 即可）
  doubao: "doubao-seed-2-1-turbo-260628",
  // Google Gemini Flash：免费层级，Vercel 海外直连无跨境问题（兜底优先于 DeepSeek）
  gemini: "gemini-2.5-flash",
  deepseek: "deepseek-chat", // DeepSeek 官方 API：全链路兜底（响应别名 deepseek-flash）
} as const;

// 模型链（主力 + 兜底）：豆包 → DeepSeek，跨平台故障分离。
const MODEL_CHAINS: Record<string, string[]> = {
  ocr_kimi: [MODELS.doubao, MODELS.gemini, MODELS.deepseek],
  ocr_doubao: [MODELS.doubao, MODELS.gemini, MODELS.deepseek],
  ocr_integrate: [MODELS.doubao, MODELS.gemini, MODELS.deepseek],
  timeline_kimi: [MODELS.doubao, MODELS.gemini, MODELS.deepseek],
  timeline_doubao: [MODELS.doubao, MODELS.gemini, MODELS.deepseek],
  timeline_integrate: [MODELS.doubao, MODELS.gemini, MODELS.deepseek],
  report_generate: [MODELS.doubao, MODELS.gemini, MODELS.deepseek],
  report_v3_generate: [MODELS.doubao, MODELS.gemini, MODELS.deepseek],
  report_review: [MODELS.doubao, MODELS.gemini, MODELS.deepseek],
  doctor_search_extract: [MODELS.doubao, MODELS.gemini, MODELS.deepseek],
  doctor_precise_match: [MODELS.doubao, MODELS.gemini, MODELS.deepseek],
};

// 深度思考档位，对齐 STAGE_THINKING
const STAGE_THINKING: Record<string, ThinkingLevel> = {
  ocr_kimi: "off",
  ocr_doubao: "off",
  ocr_integrate: "low",
  timeline_integrate: "medium",
  report_generate: "low",
  report_v3_generate: "off",
  report_review: "medium",
  doctor_search_extract: "off",
  doctor_precise_match: "medium",
};

// 确认支持 thinking 参数（方舟语法）的模型白名单；DeepSeek 官方 API 不接受该参数。
const THINKING_SUPPORTED = new Set([MODELS.doubao, "doubao-seed-2-1-pro-260915", "doubao-seed-2-1-pro-260628"]);

const TEMPERATURE = 0.1;
const MAX_TOKENS = 8192;
const MAX_RETRIES = 0; // Vercel 60s maxDuration：重试会超时冻结，快速失败换下一个模型
const RETRY_BACKOFF_MS = 1000;
const REQUEST_TIMEOUT_MS = 20_000; // 20 秒：4 stage × 2 模型 × 20s = 160s 超限，但正常 5-10s/次；挂起时 20s 快速失败

export class ArkError extends Error {
  constructor(public stage: string, message: string) {
    super(message);
    this.name = "ArkError";
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 按 stage 思考档位生成 thinking 参数；不支持的模型返回空（不加参数）。
// 关思考用 thinking.type=disabled；浅/中/高用 enabled + reasoning_effort。
function thinkingParam(model: string, stage: string): Record<string, unknown> {
  if (!THINKING_SUPPORTED.has(model)) return {};
  const level = STAGE_THINKING[stage] ?? "off";
  if (level === "off") return { thinking: { type: "disabled" } };
  return { thinking: { type: "enabled" }, reasoning_effort: level };
}

function extractDeltaText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value
      .map((part) =>
        part && typeof part === "object" && "text" in part ? String((part as { text?: unknown }).text ?? "") : ""
      )
      .join("");
  }
  return "";
}

// JSON 容错解析（含 markdown/前后杂文本），对齐 _parse_json_content
export function parseJSONContent(content: string, stage: string): Record<string, unknown> {
  let text = content.trim();
  if (text.startsWith("```")) {
    text = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  }
  const tryParse = (s: string): Record<string, unknown> | null => {
    try {
      const parsed = JSON.parse(s);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
      return null;
    } catch {
      return null;
    }
  };
  const direct = tryParse(text);
  if (direct) return direct;
  const start = text.indexOf("{");
  if (start < 0) throw new ArkError(stage, "模型未返回有效 JSON");
  const lastBrace = text.lastIndexOf("}");
  if (lastBrace > start) {
    const sliced = tryParse(text.slice(start, lastBrace + 1));
    if (sliced) return sliced;
  }
  throw new ArkError(stage, "模型未返回有效 JSON");
}

export type ChatUsage = {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
};

export type ChatResult = {
  content: string;
  reasoning: string;
  model: string;
  usage: ChatUsage | null;
};

// 流式 SSE 调用（对齐 _chat），带模型链 + 重试 + 可选 JSON 校验。
export async function chat(
  messages: ChatMessage[],
  stage: string,
  opts: { requireJSON?: boolean; model?: string } = {}
): Promise<ChatResult> {
  if (!ARK_API_KEY && !DEEPSEEK_API_KEY) {
    throw new ArkError(stage, "ARK_API_KEY / DEEPSEEK_API_KEY 均未配置");
  }
  const chain = MODEL_CHAINS[stage] ?? [opts.model ?? MODELS.deepseek];

  let lastError = "";
  for (const modelName of chain) {
    const provider = providerFor(modelName);
    if (!provider.apiKey) {
      lastError = `${modelName}（${provider.label}）API key 未配置`;
      continue; // 该 provider 未配置，直接尝试链内下一个模型
    }

    const payload: Record<string, unknown> = {
      model: modelName,
      messages,
      temperature: TEMPERATURE,
      max_tokens: MAX_TOKENS,
      stream: true,
      stream_options: { include_usage: true },
      ...thinkingParam(modelName, stage),
    };

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      let resp: Response;
      try {
        // Promise.race 强制超时：AbortSignal.timeout 对挂起的 TCP 连接可能不生效（GFW 丢包场景）
        resp = await Promise.race([
          fetch(`${provider.url}/chat/completions`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${provider.apiKey}`,
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`${modelName} fetch 强制超时`)), REQUEST_TIMEOUT_MS)
          ),
        ]);
      } catch {
        lastError = `${modelName} 网络错误`;
        if (attempt < MAX_RETRIES) {
          await sleep(RETRY_BACKOFF_MS * (attempt + 1));
          continue;
        }
        break;
      }

      if (resp.status >= 400) {
        lastError = `${modelName} HTTP ${resp.status}`;
        const retryable = [408, 409, 425, 429].includes(resp.status) || resp.status >= 500;
        if (retryable && attempt < MAX_RETRIES) {
          await sleep(RETRY_BACKOFF_MS * (attempt + 1));
          continue;
        }
        break;
      }

      if (!resp.body) {
        lastError = `${modelName} 响应无 body`;
        break;
      }

      const contentParts: string[] = [];
      const reasoningParts: string[] = [];
      let usage: ChatUsage | null = null;
      let receivedDelta = false;

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || line.startsWith(":") || !line.startsWith("data:")) continue;
            const data = line.slice(5).trim();
            if (!data || data === "[DONE]") continue;
            try {
              const chunk = JSON.parse(data);
              const choices: Array<{ delta?: unknown }> = chunk.choices ?? [];
              if (!choices.length) {
                if (chunk.usage) usage = chunk.usage;
                continue;
              }
              const delta = choices[0].delta;
              if (!delta || typeof delta !== "object") continue;
              receivedDelta = true;
              const d = delta as Record<string, unknown>;
              if (d.content !== undefined) contentParts.push(extractDeltaText(d.content));
              if (d.reasoning_content !== undefined) reasoningParts.push(extractDeltaText(d.reasoning_content));
            } catch {
              // 忽略单个坏行
            }
          }
        }
      } catch {
        lastError = `${modelName} 流读取中断`;
        if (attempt < MAX_RETRIES) {
          await sleep(RETRY_BACKOFF_MS * (attempt + 1));
          continue;
        }
        break;
      }

      const content = contentParts.join("") || reasoningParts.join("");
      if (!content.trim()) {
        lastError = receivedDelta ? `${modelName} 返回空内容` : `${modelName} 响应格式无效`;
        break;
      }

      if (opts.requireJSON) {
        try {
          parseJSONContent(content, stage);
        } catch {
          lastError = `${modelName} 返回内容非有效 JSON`;
          if (attempt < MAX_RETRIES) {
            await sleep(RETRY_BACKOFF_MS * (attempt + 1));
            continue;
          }
          break;
        }
      }

      return { content, reasoning: reasoningParts.join(""), model: modelName, usage };
    }
  }
  throw new ArkError(stage, `所有 AI 模型均不可用（最后错误：${lastError}）`);
}

// JSON 输出调用（对齐 _chat_json）：调 chat(requireJSON) 后解析为对象。
export async function chatJSON(
  messages: ChatMessage[],
  stage: string
): Promise<Record<string, unknown>> {
  const result = await chat(messages, stage, { requireJSON: true });
  return parseJSONContent(result.content, stage);
}
