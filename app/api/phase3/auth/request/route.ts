import { NextRequest, NextResponse } from "next/server";
import { requestOtp } from "@/lib/phase3/auth";

// 认证：本地 TS 逻辑（不再转发 Railway）。
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(request: NextRequest): Promise<NextResponse> {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ detail: "Invalid JSON body." }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email : "";
  const outcome = await requestOtp(email);

  const response = NextResponse.json(outcome.body, { status: outcome.status });
  if (outcome.retryAfter) {
    response.headers.set("Retry-After", String(outcome.retryAfter));
  }
  return response;
}
