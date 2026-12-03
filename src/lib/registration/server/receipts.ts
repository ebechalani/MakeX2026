import 'server-only';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReceiptType } from '../types';
import type { ReceiptStore } from './store';

export const RECEIPTS_BUCKET = 'registration-receipts';

export type SniffedReceipt = { type: ReceiptType; ext: 'jpg' | 'png' | 'webp' | 'pdf' };

function ascii(bytes: Uint8Array, from: number, to: number): string {
  return Buffer.from(bytes.subarray(from, to)).toString('latin1');
}

/** The type comes from the first bytes only, never from the browser's declared type or the file name. */
export function sniffReceipt(bytes: Uint8Array): SniffedReceipt | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { type: 'image/jpeg', ext: 'jpg' };
  if (bytes.length >= 8 && ascii(bytes, 0, 8) === '\x89PNG\r\n\x1a\n') return { type: 'image/png', ext: 'png' };
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return { type: 'image/webp', ext: 'webp' };
  if (bytes.length >= 5 && ascii(bytes, 0, 5) === '%PDF-') return { type: 'application/pdf', ext: 'pdf' };
  return null;
}

/**
 * Photos larger than this are refused (security review of the pages, finding 2): a small file can declare 20000 × 20000
 * pixels, and every thumbnail on the organiser's page would then decode 1.6 GB. Photos sent through the page are redrawn
 * to at most 2400 px, so they are never near the limit.
 */
export const RECEIPT_MAX_SIDE = 6000;
export const RECEIPT_MAX_PIXELS = 25_000_000;

/**
 * The pixel size written in the header of a JPEG, PNG or WebP; null when the header cannot be read (cut, junk where a
 * marker should be, a JPEG scan before its size, a size of 0).
 */
export function imageSize(b: Uint8Array): { width: number; height: number } | null {
  const u16be = (i: number) => (b[i] << 8) | b[i + 1];
  const u32be = (i: number) => b[i] * 0x1000000 + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);
  const u16le = (i: number) => b[i] | (b[i + 1] << 8);
  const u24le = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  const size = (width: number, height: number) => (width > 0 && height > 0 ? { width, height } : null);
  // PNG: the first chunk is IHDR, with the width and height as 32-bit numbers.
  if (b.length >= 24 && ascii(b, 0, 8) === '\x89PNG\r\n\x1a\n') return ascii(b, 12, 16) === 'IHDR' ? size(u32be(16), u32be(20)) : null;
  // JPEG: walk the segments up to the first SOFn (which holds precision, height, width).
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 8 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker === 0xff) { i += 1; continue; } // a fill byte
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { i += 2; continue; } // markers without a length
      if (marker === 0xd9 || marker === 0xda) return null; // the end, or the scan, before any size
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return size(u16be(i + 7), u16be(i + 5));
      const length = u16be(i + 2);
      if (length < 2) return null;
      i += 2 + length;
    }
    return null;
  }
  // WebP: the first chunk is VP8 (lossy), VP8L (lossless) or VP8X (extended, with the canvas size).
  if (b.length >= 30 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') {
    const chunk = ascii(b, 12, 16);
    if (chunk === 'VP8 ') return b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a ? size(u16le(26) & 0x3fff, u16le(28) & 0x3fff) : null;
    if (chunk === 'VP8L') {
      if (b[20] !== 0x2f) return null;
      const v = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0;
      return size((v & 0x3fff) + 1, ((v >>> 14) & 0x3fff) + 1);
    }
    if (chunk === 'VP8X') return size(u24le(24) + 1, u24le(27) + 1);
  }
  return null;
}

/** The object path is chosen by the server only: <account id>/<payment id>/<random uuid>.<ext>. */
export function receiptPath(accountId: string, paymentId: string, ext: SniffedReceipt['ext']): string {
  return `${accountId}/${paymentId}/${randomUUID()}.${ext}`;
}

/** Receipts in the private bucket, through the service-role client. Storage error messages carry no file content. */
export function supabaseReceipts(db: SupabaseClient): ReceiptStore {
  const bucket = () => db.storage.from(RECEIPTS_BUCKET);
  return {
    // Always a Buffer: with a Blob or File, storage-js sends the browser's declared type and ignores contentType.
    async put(path, bytes, type) {
      const { error } = await bucket().upload(path, bytes, { contentType: type, upsert: false, cacheControl: '60' });
      if (error) throw new Error(`receipt upload failed: ${error.message}`);
    },
    async link(path, seconds) {
      const { data, error } = await bucket().createSignedUrl(path, seconds);
      if (error || !data) throw new Error(`receipt link failed: ${error ? error.message : 'no data'}`);
      return data.signedUrl;
    },
    async remove(paths) {
      if (paths.length === 0) return;
      const { error } = await bucket().remove(paths);
      if (error) throw new Error(`receipt delete failed: ${error.message}`);
    },
  };
}
