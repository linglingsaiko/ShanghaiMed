import { NextRequest, NextResponse } from "next/server";
import { authConfig } from "@/lib/phase3/auth";

// 认证：本地 TS 逻辑（不再转发 Railway）。
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(_request: NextRequest): Promise<NextResponse> {
  const outcome = authConfig();
  return NextResponse.json(outcome.body, { status: outcome.status });
}
