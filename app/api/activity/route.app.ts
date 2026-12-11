import { activity } from '@/lib/sessions';
import { route } from '@/lib/http';
import { requireUser } from '@/lib/auth';

export const runtime = 'nodejs';

export const GET = route(async () => Response.json(activity((await requireUser()).id)));
