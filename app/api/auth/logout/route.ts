import { clearCookie } from '@/lib/auth';
import { route } from '@/lib/http';

export const runtime = 'nodejs';

export const POST = route(async () => new Response(null, { status: 204, headers: { 'set-cookie': clearCookie() } }));
