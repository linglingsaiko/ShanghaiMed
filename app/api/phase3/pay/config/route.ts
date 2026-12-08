import { NextRequest, NextResponse } from "next/server";
import {
   payConfig,
  hydrateStore,
} from "@/lib/phase3/orchestrator";

// 支付配置：本地 TS 逻辑（不再转发 Railway）。
// 禁用缓存，实时读取支付配置。
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(_request: NextRequest): Promise<NextResponse> {
  await hydrateStore(); // serverless 冷启动水合：跨实例读命中
  const outcome = payConfig();
  return NextResponse.json(outcome.body, { status: outcome.status });
}
