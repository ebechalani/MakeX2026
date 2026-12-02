import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { RECEIPTS_BUCKET, receiptPath, sniffReceipt } from '@/lib/registration/server/receipts';

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...Buffer.from(p, 'latin1')] : p)));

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
