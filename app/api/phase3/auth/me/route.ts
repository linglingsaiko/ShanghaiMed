import { NextRequest, NextResponse } from "next/server";
import { authMe } from "@/lib/phase3/auth";
import { SESSION_COOKIE_NAME } from "@/lib/phase3/orchestrator";

// 认证：本地 TS 逻辑（不再转发 Railway）。
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: NextRequest): Promise<NextResponse> {
  const cookieToken = request.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;
  const outcome = authMe(cookieToken);
  return NextResponse.json(outcome.body, { status: outcome.status });
}
