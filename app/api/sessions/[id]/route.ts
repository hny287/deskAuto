import { killSession } from '@/lib/sessions';
import { HttpError, route } from '@/lib/http';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  if (!(await killSession((await params).id))) throw new HttpError(404, 'No such session.');
  return new Response(null, { status: 204 });
});
