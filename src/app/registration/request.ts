// The one way the pages talk to the server (design 5.2). It never redirects by itself: each page decides what a 401
// means (section 5, "Session end"). The cookies are HttpOnly; the browser sends them, and Origin, on its own.

export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: string; field?: string };

const GENERIC = 'Something went wrong. Please try again.';
const OFFLINE = 'Could not reach the server. Check your connection and try again.';

export async function api<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; json?: unknown; form?: FormData } = {},
): Promise<ApiResult<T>> {
  const { method = 'GET', json, form } = options;
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: json !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: json !== undefined ? JSON.stringify(json) : form,
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    return { ok: false, status: 0, error: OFFLINE };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null; // not JSON, for example a proxy's error page
  }
  if (!res.ok) {
    const b = (body !== null && typeof body === 'object' ? body : {}) as { error?: unknown; field?: unknown };
    const error = typeof b.error === 'string' && b.error !== '' ? b.error : GENERIC;
    return typeof b.field === 'string'
      ? { ok: false, status: res.status, error, field: b.field }
      : { ok: false, status: res.status, error };
  }
  return { ok: true, status: res.status, data: body as T };
}
