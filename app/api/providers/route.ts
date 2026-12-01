import { PROVIDERS } from '@/lib/providers/catalog';
import { requireUser } from '@/lib/auth';
import { route } from '@/lib/http';

export const runtime = 'nodejs';
export const GET = route(async () => (await requireUser(), Response.json(PROVIDERS)));
