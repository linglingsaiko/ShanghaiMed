import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, getReportDetail } from "@/lib/phase3/orchestrator";

// 核心报告链路：本地 TS 逻辑（不再转发 Railway）。
export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  context: { params: { report_id: string } },
): Promise<NextResponse> {
  const reportId = context.params.report_id;
  const cookieToken = request.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;
  const outcome = getReportDetail(reportId, cookieToken);
  return NextResponse.json(outcome.body, { status: outcome.status });
}
