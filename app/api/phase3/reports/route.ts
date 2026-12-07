import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, listReports } from "@/lib/phase3/orchestrator";

// 核心报告链路：本地 TS 逻辑（不再转发 Railway）。
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const cookieToken = request.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;
  const outcome = listReports(cookieToken);
  return NextResponse.json(outcome.body, { status: outcome.status });
}
