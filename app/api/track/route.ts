import { NextRequest, NextResponse } from 'next/server'

/**
 * 同源埋点中转。
 *
 * 为什么需要它：点击 WhatsApp 会立即唤起外部 App / 跳转 wa.me，浏览器在页面
 * 卸载瞬间会中断尚未完成的跨域请求——即使带 keepalive。结果是"页面加载时的
 * pageview 能上报，而点击转化和停留时长全部丢失"。
 *
 * 浏览器对 sendBeacon 到【同源】地址有送达保证，所以前端 beacon 打到这里，
 * 由服务端补上 Supabase 需要的 apikey / Authorization 头再转发。
 *
 * 该网关（火山引擎代理版 Supabase）不支持 ?apikey= 查询参数，因此只能在
 * 服务端注入请求头，前端无法直连。
 */

const SUPABASE_URL =
  'https://br-bonny-jird-bd567c5f.supabase2.aidap-global.cn-beijing.volces.com'
const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJleHAiOjMzNzQxOTE4OTEsInJvbGUiOiJhbm9uIn0.6qTm-dP-118R01zn3-JO6xK6Zxxz1MIt2ZGEnFbidr0'

const ALLOWED_EVENTS = new Set([
  'pageview',
  'engage',
  'whatsapp_click',
  'consultation_click',
  'contact_click',
  'email_click',
])

const MAX_BODY_BYTES = 4096

export async function POST(request: NextRequest) {
  // 一律返回 204：埋点不能影响访客的任何正常行为
  const ok = () => new NextResponse(null, { status: 204 })

  try {
    const body = await request.text()
    if (!body || body.length > MAX_BODY_BYTES) return ok()

    const payload = JSON.parse(body)
    if (!payload || typeof payload !== 'object') return ok()
    if (!ALLOWED_EVENTS.has(String(payload.event_name))) return ok()

    await fetch(`${SUPABASE_URL}/rest/v1/website_analytics_events`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify(payload),
    })
  } catch {
    // 静默失败：埋点异常绝不影响患者访问路径
  }

  return ok()
}

export async function GET() {
  return new NextResponse(null, { status: 204 })
}
