export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Wrap a route handler: HttpError becomes its status, anything else a 500. */
export function route<A extends unknown[]>(fn: (...a: A) => Promise<Response>) {
  return async (...a: A): Promise<Response> => {
    try {
      return await fn(...a);
    } catch (e) {
      if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
      console.error(e);
      return Response.json({ error: (e as Error).message ?? 'internal error' }, { status: 500 });
    }
  };
}
