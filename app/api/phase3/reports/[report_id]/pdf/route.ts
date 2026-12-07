import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, renderReportPdf } from "@/lib/phase3/orchestrator";

// 核心报告链路：本地 TS 逻辑（不再转发 Railway）。
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(
  request: NextRequest,
  context: { params: { report_id: string } },
): Promise<NextResponse> {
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
