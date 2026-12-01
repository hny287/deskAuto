import { activity } from '@/lib/sessions';
import { route } from '@/lib/http';

export const runtime = 'nodejs';

export const GET = route(async () => Response.json(activity()));
