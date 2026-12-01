import { NextRequest, NextResponse } from 'next/server';

const sha = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

async function safeEqual(a: string, b: string) {
  const [x, y] = await Promise.all([sha(a), sha(b)]);
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

export async function middleware(req: NextRequest) {
  const pw = process.env.APP_PASSWORD;
  if (!pw) return NextResponse.next();
  const m = /^basic\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '');
  if (m) {
    try {
      const decoded = atob(m[1]);
      const i = decoded.indexOf(':');
      if (i >= 0 && (await safeEqual(decoded.slice(i + 1), pw))) return NextResponse.next();
    } catch {
      // malformed base64 falls through to 401
    }
  }
  return new NextResponse('Unauthorized', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="cua"' } });
}
