import { NextRequest, NextResponse } from "next/server";
import { logout } from "@/lib/phase3/auth";
import {
   SESSION_COOKIE_NAME, sessionCookieOptions,
  hydrateStore,
} from "@/lib/phase3/orchestrator";

// 认证：本地 TS 逻辑（不再转发 Railway）。
export const runtime = "nodejs";
// Vercel Hobby 上限 60s：允许 AI 分析后台任务在响应返回后继续跑完
export const maxDuration = 60;
export const dynamic = "force-dynamic";
export const revalidate = 0;

function isSecureRequest(request: NextRequest): boolean {
  const proto = request.headers.get("x-forwarded-proto");
  if (proto) return proto === "https";
  return request.nextUrl.protocol === "https:";
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  await hydrateStore(); // serverless 冷启动水合：跨实例读命中
  const cookieToken = request.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;
  const outcome = await logout(cookieToken);

  const response = NextResponse.json(outcome.body, { status: outcome.status });
  if (outcome.clearCookie) {
    response.cookies.set(SESSION_COOKIE_NAME, "", {
      ...sessionCookieOptions(isSecureRequest(request)),
      maxAge: 0,
    });
  }
  return response;
}
