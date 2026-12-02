import { NextRequest, NextResponse } from 'next/server';

const RAILWAY_API_URL = process.env.PHASE3_API_URL || 'http://localhost:8000';
const SESSION_COOKIE_NAME = process.env.PHASE3_SESSION_COOKIE_NAME || 'smed_session';

function onlySessionCookie(header: string | null): string | null {
  if (!header) return null;
  const prefix = `${SESSION_COOKIE_NAME}=`;
  const match = header.split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix));
  return match || null;
}

/**
 * Upload route — bypasses the standard proxyPhase3() because multipart uploads
 * can exceed the 4.5MB Serverless Function body limit. By streaming
 * request.body directly to Railway (instead of buffering via arrayBuffer()),
 * we avoid the FUNCTION_PAYLOAD_TOO_LARGE error.
 */
export async function POST(request: NextRequest) {
  try {
    const headers = new Headers();
    const cookie = onlySessionCookie(request.headers.get('cookie'));
    const contentType = request.headers.get('content-type');
    const accept = request.headers.get('accept');
    const origin = request.headers.get('origin');
    const fetchSite = request.headers.get('sec-fetch-site');

    if (cookie) headers.set('cookie', cookie);
    if (contentType) headers.set('content-type', contentType);
    if (accept) headers.set('accept', accept);
    if (origin) headers.set('origin', origin);
    if (fetchSite) headers.set('sec-fetch-site', fetchSite);

    // Stream the body directly — no buffering, no arrayBuffer()
    const upstream = await fetch(
      `${RAILWAY_API_URL}/api/upload${request.nextUrl.search}`,
      {
        method: 'POST',
        headers,
        body: request.body, // ReadableStream passthrough
        // @ts-expect-error — duplex is required for streaming in Node fetch
        duplex: 'half',
        cache: 'no-store',
        redirect: 'manual',
      }
    );

    const responseHeaders = new Headers();
    upstream.headers.forEach((value, key) => {
      const lowerKey = key.toLowerCase();
      if (
        lowerKey === 'set-cookie' ||
        lowerKey === 'content-length' ||
        lowerKey === 'content-encoding' ||
        lowerKey === 'transfer-encoding' ||
        lowerKey === 'connection'
      ) {
        return;
      }
      responseHeaders.set(key, value);
    });

    responseHeaders.set('cache-control', 'no-store');

    // Forward session cookie if upstream sets one
    const setCookie = upstream.headers.get('set-cookie');
    if (setCookie) {
      const parts = setCookie.split(',').map((s) => s.trim()).filter((s) =>
        s.startsWith(`${SESSION_COOKIE_NAME}=`)
      );
      parts.forEach((p) => responseHeaders.append('set-cookie', p));
    }

    return new NextResponse(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch {
    return NextResponse.json(
      { error: 'Phase 3 upstream service unavailable' },
      { status: 502, headers: { 'Cache-Control': 'no-store', Vary: 'Cookie' } }
    );
  }
}
