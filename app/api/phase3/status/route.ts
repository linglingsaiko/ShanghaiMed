import { NextRequest, NextResponse } from "next/server";
import {
   SESSION_COOKIE_NAME, getTaskStatus,
  hydrateStore,
} from "@/lib/phase3/orchestrator";

// 兼容旧 query 形式（前端主路径为 /status/{task_id}；此路由按 task_id query 提供）。
export const runtime = "nodejs";
// Vercel Hobby 上限 60s：允许 AI 分析后台任务在响应返回后继续跑完
export const maxDuration = 60;

export async function GET(request: NextRequest): Promise<NextResponse> {
  await hydrateStore(); // serverless 冷启动水合：跨实例读命中
  const taskId = request.nextUrl.searchParams.get("task_id");
  if (!taskId) {
    return NextResponse.json({ detail: "task_id is required." }, { status: 400 });
  }
  const cookieToken = request.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;
  const outcome = await getTaskStatus(taskId, cookieToken);
  return NextResponse.json(outcome.body, { status: outcome.status });
}
