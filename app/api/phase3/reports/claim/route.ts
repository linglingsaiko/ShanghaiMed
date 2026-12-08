import { NextRequest, NextResponse } from "next/server";
import {
  
  SESSION_COOKIE_NAME,
  claimReport,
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

  const reportId = typeof body.report_id === "string" ? body.report_id : "";
  const accessCode = typeof body.access_code === "string" ? body.access_code : "";
  const cookieToken = request.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;

  const outcome = await claimReport(reportId, accessCode, cookieToken);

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
