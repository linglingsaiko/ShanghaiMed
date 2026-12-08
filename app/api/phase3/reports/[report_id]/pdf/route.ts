import { NextRequest, NextResponse } from "next/server";
import {
   SESSION_COOKIE_NAME, renderReportPdf,
  hydrateStore,
} from "@/lib/phase3/orchestrator";

// 核心报告链路：本地 TS 逻辑（不再转发 Railway）。
export const runtime = "nodejs";
// Vercel Hobby 上限 60s：允许 AI 分析后台任务在响应返回后继续跑完
export const maxDuration = 60;
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(
  request: NextRequest,
  context: { params: { report_id: string } },
): Promise<NextResponse> {
  await hydrateStore(); // serverless 冷启动水合：跨实例读命中
  const reportId = context.params.report_id;
  const cookieToken = request.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;
  const outcome = renderReportPdf(reportId, cookieToken);

  if (outcome.status === 200) {
    return new NextResponse(outcome.body as string, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  return NextResponse.json(outcome.body, { status: outcome.status });
}
