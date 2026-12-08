import { NextRequest, NextResponse } from "next/server";
import { hydrateStore } from "@/lib/phase3/orchestrator";
import { requestOtp } from "@/lib/phase3/auth";

// 认证：本地 TS 逻辑（不再转发 Railway）。
export const runtime = "nodejs";
// Vercel Hobby 上限 60s：允许 AI 分析后台任务在响应返回后继续跑完
export const maxDuration = 60;
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(request: NextRequest): Promise<NextResponse> {
  await hydrateStore(); // serverless 冷启动水合：跨实例读命中
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ detail: "Invalid JSON body." }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email : "";
  const outcome = await requestOtp(email);

  const response = NextResponse.json(outcome.body, { status: outcome.status });
  if (outcome.retryAfter) {
    response.headers.set("Retry-After", String(outcome.retryAfter));
  }
  return response;
}
