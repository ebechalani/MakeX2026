import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { DuplicateError, NotSetUpError } from '@/lib/registration/server/errors';
import {
  assertSameOrigin, clientIpBucket, fail, HttpError, idParam, json, readCapped, readJson, readMultipart, valid,
} from '@/lib/registration/server/http';

const ORIGIN = 'https://make-x2026.vercel.app';
const SAME = { origin: ORIGIN, host: 'make-x2026.vercel.app', 'sec-fetch-site': 'same-origin' };

const post = (headers: Record<string, string>, body?: BodyInit) => new NextRequest(`${ORIGIN}/api/x`, { method: 'POST', headers, body });
const refused = (status: number, message?: string) => (e: unknown) =>
  e instanceof HttpError && e.status === status && (message === undefined || e.message === message);

/** A body sent in chunks without Content-Length; `pulled` counts the chunks read, `cancelled` tells whether reading stopped. */
function chunked(total: number, size = 1024) {
  const state = { pulled: 0, cancelled: false };
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= total) { controller.close(); return; }
      const n = Math.min(size, total - sent);
      sent += n;
      state.pulled += 1;
      controller.enqueue(new Uint8Array(n).fill(0x7b));
    },
    cancel() { state.cancelled = true; },
  });
  return { stream, state };
}
type NextInit = NonNullable<ConstructorParameters<typeof NextRequest>[1]>;
const streamed = (headers: Record<string, string>, stream: ReadableStream<Uint8Array>) =>
  new NextRequest(`${ORIGIN}/api/x`, { method: 'POST', headers, body: stream, duplex: 'half' } as NextInit);

/** Runs fn with console.error captured. */
function capture<T>(fn: () => T): { value: T; logged: string[] } {
  const logged: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => { logged.push(args.map(String).join(' ')); };
  try { return { value: fn(), logged }; } finally { console.error = original; }
}

describe('assertSameOrigin (CSRF)', () => {
  test('same origin passes, also behind a proxy that sets x-forwarded-host, and without Sec-Fetch-Site', () => {
    assert.doesNotThrow(() => assertSameOrigin(post(SAME)));
    assert.doesNotThrow(() => assertSameOrigin(post({ origin: ORIGIN, host: 'internal:3000', 'x-forwarded-host': 'make-x2026.vercel.app' })));
    assert.doesNotThrow(() => assertSameOrigin(post({ origin: ORIGIN, host: 'internal:3000', 'x-forwarded-host': 'make-x2026.vercel.app, proxy.example' })));
    assert.doesNotThrow(() => assertSameOrigin(post({ origin: ORIGIN, host: 'make-x2026.vercel.app' })));
    assert.doesNotThrow(() => assertSameOrigin(post({ origin: 'http://127.0.0.1:3917', host: '127.0.0.1:3917' })));
  });

  test('missing Origin, a foreign Origin, "null", another port, cross-site or same-site Sec-Fetch-Site → 403', () => {
    const cases: Record<string, string>[] = [
      { host: SAME.host },
      { ...SAME, origin: 'https://evil.example' },
      { ...SAME, origin: 'null' },
      { ...SAME, origin: 'not a url' },
      { ...SAME, origin: 'https://make-x2026.vercel.app:8443' },
      { ...SAME, origin: 'https://evil.example', 'x-forwarded-host': 'make-x2026.vercel.app' },
      { origin: ORIGIN, host: 'make-x2026.vercel.app', 'x-forwarded-host': 'evil.example' },
      { ...SAME, 'sec-fetch-site': 'cross-site' },
      { ...SAME, 'sec-fetch-site': 'same-site' },
      { ...SAME, 'sec-fetch-site': 'none' },
    ];
    for (const headers of cases) {
      assert.throws(() => assertSameOrigin(post(headers)), refused(403, 'This request was refused.'), JSON.stringify(headers));
    }
  });
});

describe('clientIpBucket', () => {
  const r = (h: Record<string, string>) => new NextRequest(ORIGIN, { headers: h });
  test('IPv4 as is, IPv6 cut to its /64, mapped IPv4, otherwise unknown', () => {
    assert.equal(clientIpBucket(r({ 'x-real-ip': '203.0.113.9' })), '203.0.113.9');
    assert.equal(clientIpBucket(r({ 'x-forwarded-for': '203.0.113.9, 10.0.0.1' })), '203.0.113.9');
    assert.equal(clientIpBucket(r({ 'x-real-ip': '198.51.100.7', 'x-forwarded-for': '203.0.113.9' })), '198.51.100.7', 'x-real-ip first');
    assert.equal(clientIpBucket(r({ 'x-real-ip': '2001:db8:1:2:3:4:5:6' })), '2001:0db8:0001:0002::/64');
    assert.equal(clientIpBucket(r({ 'x-real-ip': '2001:db8:1:2:ffff:4:5:6' })), '2001:0db8:0001:0002::/64', 'one /64, one bucket');
    assert.equal(clientIpBucket(r({ 'x-real-ip': '2001:db8::1' })), '2001:0db8:0000:0000::/64');
    assert.equal(clientIpBucket(r({ 'x-real-ip': '::ffff:198.51.100.7' })), '198.51.100.7');
    assert.equal(clientIpBucket(r({ 'x-real-ip': 'not-an-ip' })), 'unknown');
    assert.equal(clientIpBucket(r({})), 'unknown');
  });
  test('an empty x-real-ip falls back to x-forwarded-for', () => {
    assert.equal(clientIpBucket(r({ 'x-real-ip': '', 'x-forwarded-for': '203.0.113.9, 10.0.0.1' })), '203.0.113.9');
  });
  test('every way of writing one IPv6 address gives one bucket (embedded IPv4, zero runs, letter case, zone)', () => {
    for (const ip of ['1:2::3:4:5:1.2.3.4', '1:2:0:3:4:5:102:304', '0001:0002:0000:0003:0004:0005:0102:0304', '1:2:0:3::5:102:304']) {
      assert.equal(clientIpBucket(r({ 'x-real-ip': ip })), '0001:0002:0000:0003::/64', ip);
    }
    assert.equal(clientIpBucket(r({ 'x-real-ip': '2001:DB8:A::1' })), '2001:0db8:000a:0000::/64');
    assert.equal(clientIpBucket(r({ 'x-real-ip': 'fe80::1%eth0' })), 'fe80:0000:0000:0000::/64');
    assert.equal(clientIpBucket(r({ 'x-real-ip': '::' })), '0000:0000:0000:0000::/64');
    assert.equal(clientIpBucket(r({ 'x-real-ip': '::ffff:c633:6407' })), '198.51.100.7', 'mapped IPv4 written in hex');
  });
});

describe('body readers', () => {
  test('readCapped: a declared length over the cap → 413 without reading', async () => {
    const { stream, state } = chunked(64 * 1024);
    await assert.rejects(readCapped(streamed({ ...SAME, 'content-length': String(64 * 1024) }, stream), 1024), refused(413, 'The request is too large.'));
    assert.equal(state.pulled <= 1, true, 'nothing read beyond what the stream offers up front');
  });

  test('readCapped: a chunked stream over the cap → 413, and reading stops early', async () => {
    const { stream, state } = chunked(10 * 1024 * 1024);
    await assert.rejects(readCapped(streamed(SAME, stream), 16 * 1024), refused(413, 'The request is too large.'));
    assert.equal(state.cancelled, true);
    assert.ok(state.pulled < 40, `pulled ${state.pulled} chunks of 10 240`);
  });

  test('readCapped: a body at the cap is returned whole; no body gives an empty buffer', async () => {
    const { stream } = chunked(4096, 1000);
    const bytes = await readCapped(streamed(SAME, stream), 4096);
    assert.equal(bytes.length, 4096);
    assert.equal((await readCapped(new Request(ORIGIN), 10)).length, 0);
  });

  test('readJson: 415 without the JSON type, 400 for bad JSON or a non-object, 413 over the cap', async () => {
    const ok = await readJson(post({ ...SAME, 'content-type': 'application/json; charset=utf-8' }, '{"a":1}'));
    assert.deepEqual(ok, { a: 1 });
    await assert.rejects(readJson(post(SAME, '{"a":1}')), refused(415, 'Send the data as JSON.'));
    await assert.rejects(readJson(post({ ...SAME, 'content-type': 'text/plain' }, '{"a":1}')), refused(415));
    await assert.rejects(readJson(post({ ...SAME, 'content-type': 'application/x-www-form-urlencoded' }, 'a=1')), refused(415));
    await assert.rejects(readJson(post({ ...SAME, 'content-type': 'application/json' }, '{"a":')), refused(400, 'The request is not valid JSON.'));
    await assert.rejects(readJson(post({ ...SAME, 'content-type': 'application/json' }, '')), refused(400, 'The request is not valid JSON.'));
    for (const body of ['[1,2]', 'null', '"text"', '5']) {
      await assert.rejects(readJson(post({ ...SAME, 'content-type': 'application/json' }, body)), refused(400, 'The request is not valid.'));
    }
    const big = JSON.stringify({ text: 'x'.repeat(5000) });
    await assert.rejects(readJson(post({ ...SAME, 'content-type': 'application/json' }, big), 4096), refused(413));
    const { stream } = chunked(40 * 1024);
    await assert.rejects(readJson(streamed({ ...SAME, 'content-type': 'application/json' }, stream)), refused(413), '16 KB by default, chunked');
  });

  test('readMultipart: 415 for another type; a form is read with its file', async () => {
    await assert.rejects(readMultipart(post({ ...SAME, 'content-type': 'application/json' }, '{}'), 1024), refused(415, 'Send the form as multipart/form-data.'));
    const form = new FormData();
    form.set('method', 'omt');
    form.set('receipt', new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], 'r.pdf', { type: 'application/pdf' }));
    const req = new NextRequest(`${ORIGIN}/api/x`, { method: 'POST', headers: SAME, body: form });
    const read = await readMultipart(req, 64 * 1024);
    assert.equal(read.get('method'), 'omt');
    const file = read.get('receipt');
    assert.ok(file !== null && typeof file !== 'string');
    assert.equal(file.size, 5);
    const over = new FormData();
    over.set('receipt', new File([new Uint8Array(5000)], 'r.pdf'));
    await assert.rejects(readMultipart(new NextRequest(`${ORIGIN}/api/x`, { method: 'POST', headers: SAME, body: over }), 4096), refused(413));
    await assert.rejects(readMultipart(post({ ...SAME, 'content-type': 'multipart/form-data; boundary=x' }, 'not a form'), 4096),
      refused(400, 'The form could not be read.'));
  });
});

describe('answers', () => {
  test('json() is private, never cached and not sniffed', async () => {
    const res = json({ a: 1 }, 201, { 'X-Extra': 'yes' });
    assert.equal(res.status, 201);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-extra'), 'yes');
    assert.deepEqual(await res.json(), { a: 1 });
  });

  test('fail(HttpError) keeps its status, field and headers', async () => {
    const res = fail(new HttpError(429, 'Too many attempts.', { headers: { 'Retry-After': '900' }, field: 'username' }));
    assert.equal(res.status, 429);
    assert.equal(res.headers.get('retry-after'), '900');
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(await res.json(), { error: 'Too many attempts.', field: 'username' });
    const plain = fail(new HttpError(403, 'This request was refused.'));
    assert.deepEqual(await plain.json(), { error: 'This request was refused.' }, 'no field key when there is none');
  });

  test('fail(NotSetUpError) → 503; an unmapped DuplicateError → 409; anything else → 500 without a stack', async () => {
    const notSetUp = capture(() => fail(new NotSetUpError('reg_settings row missing')));
    assert.equal(notSetUp.value.status, 503);
    assert.deepEqual(await notSetUp.value.json(), { error: 'Registration is not set up yet.' });
    const dup = capture(() => fail(new DuplicateError()));
    assert.equal(dup.value.status, 409);
    assert.deepEqual(await dup.value.json(), { error: 'This record already exists.' });
    const boom = capture(() => fail(new Error('student insert: invalid value (22P02)')));
    assert.equal(boom.value.status, 500);
    const text = await boom.value.text();
    assert.deepEqual(JSON.parse(text), { error: 'Something went wrong. Please try again.' });
    assert.ok(!text.includes('stack') && !text.includes('22P02'));
    assert.deepEqual(boom.logged, ['[registration] student insert: invalid value (22P02)'], 'only the message, with the prefix');
    const thrown = capture(() => fail('a string'));
    assert.equal(thrown.value.status, 500);
  });

  test('fail() recognises the errors of another copy of errors.ts by their name', async () => {
    const foreign = new Error('duplicate');
    foreign.name = 'DuplicateError';
    assert.equal(capture(() => fail(foreign)).value.status, 409);
    const missing = new Error('not set up');
    missing.name = 'NotSetUpError';
    assert.equal(capture(() => fail(missing)).value.status, 503);
  });

  test('valid() returns the value or throws a 400 with the field', () => {
    assert.equal(valid({ ok: true, value: 5 }), 5);
    assert.throws(() => valid({ ok: false, field: 'email', error: 'Enter a valid e-mail address.' }),
      (e: unknown) => e instanceof HttpError && e.status === 400 && e.extra.field === 'email' && e.message === 'Enter a valid e-mail address.');
  });

  test('idParam: a UUID passes; abc, an upper-case UUID or an injection attempt → 404 with the sentence', async () => {
    const id = randomUUID();
    assert.equal(await idParam({ params: Promise.resolve({ id }) }, 'This student was not found.'), id);
    for (const bad of ['abc', id.toUpperCase(), `${id}'`, `${id},id.eq.x`, '']) {
      await assert.rejects(idParam({ params: Promise.resolve({ id: bad }) }, 'This student was not found.'),
        refused(404, 'This student was not found.'));
    }
  });
});
