import { NextResponse, type NextRequest } from 'next/server';

export function middleware(req: NextRequest) {
  const pw = process.env.APP_PASSWORD;
  if (!pw) return NextResponse.next();
  const auth = req.headers.get('authorization') ?? '';
  if (auth.startsWith('Basic ')) {
    const decoded = atob(auth.slice(6));
    if (decoded.slice(decoded.indexOf(':') + 1) === pw) return NextResponse.next();
  }
  return new NextResponse('Unauthorized', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="cua"' } });
}
