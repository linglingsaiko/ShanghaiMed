import { NextRequest, NextResponse } from "next/server";
import { getMultiPatientGroup } from "@/lib/phase3/multi-patient";
import { SESSION_COOKIE_NAME } from "@/lib/phase3/orchestrator";

// 多患者分组：本地 TS 逻辑（不再转发 Railway）。
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(
  request: NextRequest,
  context: { params: { group_id: string } },
): Promise<NextResponse> {
  const groupId = context.params.group_id;
  const cookieToken = request.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;
  const outcome = getMultiPatientGroup(groupId, cookieToken);
  return NextResponse.json(outcome.body, { status: outcome.status });
}
