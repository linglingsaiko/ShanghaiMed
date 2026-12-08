import { NextRequest, NextResponse } from "next/server";
import {
   SESSION_COOKIE_NAME, capturePayment,
  hydrateStore,
} from "@/lib/phase3/orchestrator";

// 捕获支付订单：本地 TS 逻辑（不再转发 Railway）。
export const runtime = "nodejs";
// Vercel Hobby 上限 60s：允许 AI 分析后台任务在响应返回后继续跑完
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest): Promise<NextResponse> {
  await hydrateStore(); // serverless 冷启动水合：跨实例读命中
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ detail: "Invalid JSON body." }, { status: 400 });
  }

  const cookieToken = request.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;
  const outcome = await capturePayment({
    order_id: typeof body.order_id === "string" ? body.order_id : "",
    file_id: typeof body.file_id === "string" ? body.file_id : "",
    report_id: typeof body.report_id === "string" ? body.report_id : null,
    cookieToken,
  });
  return NextResponse.json(outcome.body, { status: outcome.status });
}
