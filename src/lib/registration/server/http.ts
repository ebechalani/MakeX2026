import 'server-only';
import { isIP } from 'node:net';
import { NextResponse, type NextRequest } from 'next/server';
import { UUID_RE, type Check } from '../validate';
import { DuplicateError, NotSetUpError } from './errors';

// Answers, the same-origin guard, capped body readers and the client IP bucket (design 4.9).

/** An answer with a status and a sentence for the person; `field` names the form field it belongs to. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra: { headers?: Record<string, string>; field?: string } = {},
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

const BASE_HEADERS: Record<string, string> = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

/** Every JSON answer is private and never cached. */
export function json(body: unknown, status = 200, headers: Record<string, string> = {}): NextResponse {
  return NextResponse.json(body, { status, headers: { ...BASE_HEADERS, ...headers } });
}

/**
 * The demo memory store is shared through globalThis, so its errors may come from another copy of errors.ts when Next
 * loads a module twice in one process: the class name is checked as well as the class.
 */
function isError(e: unknown, cls: typeof DuplicateError | typeof NotSetUpError, name: string): boolean {
  return e instanceof cls || (e instanceof Error && e.name === name);
}

/** Maps any error to a JSON answer. Only the error message is logged: never a body, password, token or name. */
export function fail(e: unknown): NextResponse {
  if (e instanceof HttpError) {
    if (e.status >= 500) console.error(`[registration] ${e.message}`);
    const body: { error: string; field?: string } = { error: e.message };
    if (e.extra.field !== undefined) body.field = e.extra.field;
    return json(body, e.status, e.extra.headers ?? {});
  }
  const message = e instanceof Error ? e.message : String(e);
  console.error(`[registration] ${message}`);
  if (isError(e, NotSetUpError, 'NotSetUpError')) return json({ error: 'Registration is not set up yet.' }, 503);
  if (isError(e, DuplicateError, 'DuplicateError')) return json({ error: 'This record already exists.' }, 409);
  return json({ error: 'Something went wrong. Please try again.' }, 500);
}

/** A failed validation becomes a 400 with its field. */
export function valid<T>(c: Check<T>): T {
  if (!c.ok) throw new HttpError(400, c.error, { field: c.field });
  return c.value;
}

/**
 * CSRF guard, first on every POST, PATCH and DELETE: the Origin header is required and its host must equal the first
 * x-forwarded-host value, else host (as Next compares it for Server Actions). Sec-Fetch-Site, when sent, must be
 * same-origin.
 */
export function assertSameOrigin(req: NextRequest): void {
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || req.headers.get('host');
  let originHost: string | null = null;
  try {
    originHost = origin && origin !== 'null' ? new URL(origin).host : null;
  } catch {
    originHost = null;
  }
  if (!originHost || !host || originHost !== host) throw new HttpError(403, 'This request was refused.');
  const site = req.headers.get('sec-fetch-site');
  if (site !== null && site !== 'same-origin') throw new HttpError(403, 'This request was refused.');
}

/** Reads the body with a hard byte cap, whether or not Content-Length is sent (chunked uploads have none). */
export async function readCapped(req: Request, maxBytes: number): Promise<Buffer> {
  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new HttpError(413, 'The request is too large.');
  if (!req.body) return Buffer.alloc(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new HttpError(413, 'The request is too large.');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** A JSON object body: 16 KB by default (log-ins 4 KB, settings 32 KB). */
export async function readJson(req: NextRequest, maxBytes = 16 * 1024): Promise<Record<string, unknown>> {
  if (!(req.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'Send the data as JSON.');
  }
  const raw = await readCapped(req, maxBytes);
  let value: unknown;
  try {
    value = JSON.parse(raw.toString('utf8'));
  } catch {
    throw new HttpError(400, 'The request is not valid JSON.');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'The request is not valid.');
  return value as Record<string, unknown>;
}

/** A multipart form, read with the cap first (Next puts no limit on route handler bodies). */
export async function readMultipart(req: NextRequest, maxBytes: number): Promise<FormData> {
  const type = req.headers.get('content-type') ?? '';
  if (!type.toLowerCase().startsWith('multipart/form-data')) throw new HttpError(415, 'Send the form as multipart/form-data.');
  const body = await readCapped(req, maxBytes);
  try {
    return await new Response(new Uint8Array(body), { headers: { 'content-type': type } }).formData();
  } catch {
    throw new HttpError(400, 'The form could not be read.');
  }
}

/**
 * The rate-limit bucket of the caller: IPv4 as is, IPv6 cut to its /64 (one home or phone network), else `unknown`.
 * On Vercel the platform sets these headers; elsewhere the client controls them. An empty x-real-ip counts as absent.
 */
export function clientIpBucket(req: NextRequest): string {
  const raw = (req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for')?.split(',')[0] || '').trim();
  const kind = isIP(raw);
  if (kind === 4) return raw;
  if (kind !== 6) return 'unknown';
  // The URL parser writes every form of one address the same way (embedded IPv4, zero runs, letter case); a zone is dropped.
  let host: string;
  try {
    host = new URL(`http://[${raw.replace(/%.*$/, '')}]`).hostname.slice(1, -1);
  } catch {
    return 'unknown';
  }
  const [head, tail = ''] = host.split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const groups = host.includes('::') ? [...h, ...Array<string>(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
  if (groups.slice(0, 6).join(':') === '0:0:0:0:0:ffff') {
    // IPv4-mapped (::ffff:a.b.c.d): the IPv4 bucket.
    const [hi, lo] = groups.slice(6).map((g) => parseInt(g, 16));
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  return `${groups.slice(0, 4).map((g) => g.padStart(4, '0')).join(':')}::/64`;
}

/** The `[id]` of a dynamic route: anything but a UUID is a 404, so Postgres is never sent a malformed uuid. */
export async function idParam(ctx: { params: Promise<{ id: string }> }, notFound: string): Promise<string> {
  const { id } = await ctx.params;
  if (typeof id !== 'string' || !UUID_RE.test(id)) throw new HttpError(404, notFound);
  return id;
}
