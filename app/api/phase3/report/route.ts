import { NextResponse } from 'next/server';

// 历史死代码：后端 main.py 无 POST /api/report（单数）路由，前端也未调用。
// 已彻底脱离 Railway 转发，保留此 route 仅为返回明确的 404，避免误调用得到 500。
export async function POST() {
  return NextResponse.json({ detail: 'Not found' }, { status: 404 });
}
