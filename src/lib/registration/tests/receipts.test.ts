import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { imageSize, RECEIPT_MAX_PIXELS, RECEIPT_MAX_SIDE, RECEIPTS_BUCKET, receiptPath, sniffReceipt } from '@/lib/registration/server/receipts';
import { bytes, jpeg, png, webpVp8, webpVp8l, webpVp8x } from './images';

test('sniffReceipt recognises the four magic numbers', () => {
  assert.deepEqual(sniffReceipt(bytes([0xff, 0xd8, 0xff, 0xe0], 'JFIF')), { type: 'image/jpeg', ext: 'jpg' });
  assert.deepEqual(sniffReceipt(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'IHDR')), { type: 'image/png', ext: 'png' });
  assert.deepEqual(sniffReceipt(bytes('RIFF', [0x24, 0, 0, 0], 'WEBPVP8 ')), { type: 'image/webp', ext: 'webp' });
  assert.deepEqual(sniffReceipt(bytes('%PDF-1.7\n')), { type: 'application/pdf', ext: 'pdf' });
  assert.deepEqual(sniffReceipt(Buffer.from('%PDF-')), { type: 'application/pdf', ext: 'pdf' });
});

test('anything else gives null: HTML, GIF, an empty buffer, truncated or misplaced magic numbers', () => {
  for (const b of [bytes('<html><body>%PDF-</body></html>'), bytes('GIF89a'), new Uint8Array(0), bytes([0xff, 0xd8]),
    bytes([0x89], 'PNG'), bytes('RIFF', [0, 0, 0, 0], 'WAVE'), bytes(' %PDF-1.7'), bytes('%PDF')]) {
    assert.equal(sniffReceipt(b), null);
  }
});

test('receiptPath matches the SQL CHECK and is random', () => {
  const check = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/;
  const account = randomUUID();
  const payment = randomUUID();
  for (const ext of ['jpg', 'png', 'webp', 'pdf'] as const) {
    const path = receiptPath(account, payment, ext);
    assert.match(path, check);
    assert.ok(path.startsWith(`${account}/${payment}/`));
    assert.ok(path.endsWith(`.${ext}`));
  }
  assert.notEqual(receiptPath(account, payment, 'pdf'), receiptPath(account, payment, 'pdf'));
  assert.equal(RECEIPTS_BUCKET, 'registration-receipts');
});

// ---- imageSize: the pixel size in the header of a photo (security review of the pages, finding 2) ----

test('imageSize reads PNG, JPEG (baseline and progressive, after an EXIF segment) and the three WebP forms', () => {
  assert.deepEqual(imageSize(png(64, 48)), { width: 64, height: 48 });
  assert.deepEqual(imageSize(png(20000, 20000)), { width: 20000, height: 20000 });
  assert.deepEqual(imageSize(jpeg(2400, 1800)), { width: 2400, height: 1800 });
  assert.deepEqual(imageSize(jpeg(7000, 10, 0xc2)), { width: 7000, height: 10 });
  // A fill byte before a marker is allowed.
  assert.deepEqual(imageSize(bytes([0xff, 0xd8, 0xff, 0xff, 0xc0, 0, 17, 8, 0, 30, 0, 40, 3], new Array(9).fill(0))), { width: 40, height: 30 });
  assert.deepEqual(imageSize(webpVp8(640, 480)), { width: 640, height: 480 });
  assert.deepEqual(imageSize(webpVp8l(300, 200)), { width: 300, height: 200 });
  assert.deepEqual(imageSize(webpVp8x(8000, 9000)), { width: 8000, height: 9000 });
  assert.equal(RECEIPT_MAX_SIDE, 6000);
  assert.equal(RECEIPT_MAX_PIXELS, 25_000_000);
});

test('imageSize gives null when the header cannot be read: cut, junk where a marker should be, no size before the scan, size 0', () => {
  const cases: [string, Uint8Array][] = [
    ['a PNG cut inside IHDR', png(10, 10).subarray(0, 20)],
    ['a PNG whose first chunk is not IHDR', bytes([0x89], 'PNG\r\n\x1a\n', [0, 0, 0, 13], 'tEXt', new Array(17).fill(0))],
    ['a PNG of width 0', png(0, 10)],
    ['SOI only', bytes([0xff, 0xd8, 0xff])],
    ['junk after SOI', bytes([0xff, 0xd8, 0x00, 0x00, 0xff, 0xc0], new Array(20).fill(0))],
    ['an APP1 longer than the file', bytes([0xff, 0xd8, 0xff, 0xe1, 0x0f, 0xa0], new Array(10).fill(0))],
    ['a segment length below 2', bytes([0xff, 0xd8, 0xff, 0xe0, 0, 1], new Array(20).fill(0))],
    ['the scan starts before any SOF', bytes([0xff, 0xd8, 0xff, 0xda, 0, 8], new Array(6).fill(0), [0xff, 0xc0, 0, 17, 8, 0, 9, 0, 9], new Array(10).fill(0))],
    ['EOI before any SOF', bytes([0xff, 0xd8, 0xff, 0xd9], new Array(20).fill(0))],
    ['a JPEG of height 0 (DNL)', jpeg(100, 0)],
    ['a WebP cut after the chunk name', bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 ')],
    ['a VP8 chunk without its start code', bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 ', new Array(16).fill(0))],
    ['a VP8L chunk without its signature', bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8L', new Array(16).fill(0))],
    ['an unknown WebP chunk', bytes('RIFF', [0, 0, 0, 0], 'WEBPABCD', new Array(16).fill(0))],
    ['a PDF', bytes('%PDF-1.7\n')],
    ['nothing', new Uint8Array(0)],
  ];
  for (const [name, b] of cases) assert.equal(imageSize(b), null, name);
});
