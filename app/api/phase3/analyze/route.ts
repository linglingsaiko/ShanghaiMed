import { NextRequest, NextResponse } from "next/server";
import {
  
  SESSION_COOKIE_NAME,
  startAnalysis,
  sessionCookieOptions,
  hydrateStore,
} from "@/lib/phase3/orchestrator";

// 核心报告链路：本地 TS 逻辑（不再转发 Railway）。
export const runtime = "nodejs";
// Vercel Hobby 上限 60s：允许 AI 分析后台任务在响应返回后继续跑完
export const maxDuration = 60;

function isSecureRequest(request: NextRequest): boolean {
  const proto = request.headers.get("x-forwarded-proto");
  if (proto) return proto === "https";
  return request.nextUrl.protocol === "https:";
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  await hydrateStore(); // serverless 冷启动水合：跨实例读命中
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ detail: "Invalid JSON body." }, { status: 400 });
  }

  // wait 默认 false（异步 + 前端轮询 status_url）；同步模式需显式传 body.wait=true 或 ?wait=true
  // （同步会阻塞响应直至分析完成，AI 链路慢时撞 Cloudflare 60s 网关 → 504）
  const wait =
    (typeof body.wait === "boolean" && body.wait) ||
    request.nextUrl.searchParams.get("wait") === "true";
  const cookieToken = request.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;

  const outcome = await startAnalysis({
    file_ids: Array.isArray(body.file_ids) ? (body.file_ids as string[]) : [],
    chief_complaint: typeof body.chief_complaint === "string" ? body.chief_complaint : "",
    language: typeof body.language === "string" ? body.language : undefined,
    email: typeof body.email === "string" ? body.email : null,
    wait,
    cookieToken,
  });

  const response = NextResponse.json(outcome.body, { status: outcome.status });
  if (outcome.sessionToken) {
    response.cookies.set(
      SESSION_COOKIE_NAME,
      outcome.sessionToken,
      sessionCookieOptions(isSecureRequest(request)),
    );
  }
  return response;
}
