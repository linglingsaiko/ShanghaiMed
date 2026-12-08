import { NextRequest, NextResponse } from "next/server";
import { confirmMultiPatientGroup } from "@/lib/phase3/multi-patient";
import {
   SESSION_COOKIE_NAME,
  hydrateStore,
} from "@/lib/phase3/orchestrator";

// 多患者分组：本地 TS 逻辑（不再转发 Railway）。
export const runtime = "nodejs";
// Vercel Hobby 上限 60s：允许 AI 分析后台任务在响应返回后继续跑完
export const maxDuration = 60;
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(
  request: NextRequest,
  context: { params: { group_id: string } },
): Promise<NextResponse> {
  await hydrateStore(); // serverless 冷启动水合：跨实例读命中
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ detail: "Invalid JSON body." }, { status: 400 });
  }

  const groupId = context.params.group_id;
  const wait = request.nextUrl.searchParams.get("wait") !== "false";
  const cookieToken = request.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;

  const outcome = await confirmMultiPatientGroup(
    groupId,
    {
      patients: Array.isArray(body.patients)
        ? (body.patients as {
            patient_id: string;
            patient_name?: string | null;
            patient_mrn?: string | null;
            page_numbers: number[];
          }[])
        : [],
      excluded_pages: Array.isArray(body.excluded_pages)
        ? (body.excluded_pages as number[])
        : [],
    },
    cookieToken,
    wait,
  );

  return NextResponse.json(outcome.body, { status: outcome.status });
}
