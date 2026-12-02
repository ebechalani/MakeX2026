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
