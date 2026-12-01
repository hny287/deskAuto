import { PROVIDERS } from '@/lib/providers/catalog';

export const runtime = 'nodejs';
export const GET = () => Response.json(PROVIDERS);
