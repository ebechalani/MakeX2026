// The smallest photo headers that a browser and imageSize (server/receipts.ts) read: PNG, JPEG and the three WebP forms.
// Only the bytes up to the pixel size are real; nothing after them is ever decoded in the tests.

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n: number) => [(n >>> 8) & 255, n & 255];
const le16 = (n: number) => [n & 255, (n >>> 8) & 255];
const le24 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];

/** Numbers as bytes, strings as Latin-1 bytes. */
export const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...Buffer.from(p, 'latin1')] : p)));

/** The PNG signature and its IHDR chunk (33 bytes). */
export const png = (w: number, h: number) => bytes([0x89], 'PNG\r\n\x1a\n', u32(13), 'IHDR', u32(w), u32(h), [8, 6, 0, 0, 0], u32(0));

/** SOI, an APP1 segment (as a phone's EXIF), then the given SOF marker with the size, and EOI. */
export const jpeg = (w: number, h: number, sof = 0xc0) =>
  bytes([0xff, 0xd8, 0xff, 0xe1], u16(8), 'Exif\0\0', [0xff, sof], u16(17), [8], u16(h), u16(w), [3],
    [1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1], [0xff, 0xd9]);

/** RIFF, WEBP, the chunk name and size, then the chunk's first bytes. */
const webp = (chunk: string, body: number[]) => bytes('RIFF', u32(0), 'WEBP', chunk, u32(0), body);
/** Lossy: the frame tag, the start code, then 14-bit width and height. */
export const webpVp8 = (w: number, h: number) => webp('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(w), ...le16(h), 0, 0]);
/** Lossless: the signature 0x2f, then width - 1 and height - 1 in 14 bits each. */
export const webpVp8l = (w: number, h: number) => {
  const v = ((w - 1) | ((h - 1) << 14)) >>> 0;
  return webp('VP8L', [0x2f, v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255, 0, 0, 0, 0, 0]);
};
/** Extended: flags, then the canvas width - 1 and height - 1 in 24 bits each. */
export const webpVp8x = (w: number, h: number) => webp('VP8X', [0, 0, 0, 0, ...le24(w - 1), ...le24(h - 1), 0, 0]);
