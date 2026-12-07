/**
 * imageFixture.ts — PNG bytes for upload tests, built with Node's zlib (no
 * image library in this repo).
 *
 * - `solidPng`: a real, decodable PNG of one colour.
 * - `unreadablePng`: a PNG whose header is whole (so its size reads) but
 *   whose pixel data is cut off. The print builders' image pipeline reads
 *   the size, passes the print-quality check, then cannot decode the pixels
 *   — the same shape as the 10/12-bit AVIF photos found on production
 *   (2026-12), which the bundled decoder reads the header of but cannot
 *   decode. The restaurant gallery upload stores bytes as sent, so this is
 *   how such a photo reaches a restaurant's gallery.
 */
import { crc32, deflateSync } from "zlib";

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const chunk = (type: string, data: Buffer): Buffer => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typed = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed));
  return Buffer.concat([length, typed, crc]);
};

/** 8-bit RGB, no interlace. */
const ihdr = (width: number, height: number): Buffer => {
  const data = Buffer.alloc(13);
  data.writeUInt32BE(width, 0);
  data.writeUInt32BE(height, 4);
  data[8] = 8; // bit depth
  data[9] = 2; // colour type: RGB
  return chunk("IHDR", data);
};

const pixels = (
  width: number,
  height: number,
  rgb: [number, number, number]
): Buffer => {
  const row = Buffer.alloc(1 + width * 3); // filter byte 0, then RGB
  for (let x = 0; x < width; x++) row.set(rgb, 1 + x * 3);
  return deflateSync(Buffer.concat(Array.from({ length: height }, () => row)));
};

/** A decodable PNG filled with one colour. */
export const solidPng = (
  width: number,
  height: number,
  rgb: [number, number, number] = [200, 16, 46]
): Buffer =>
  Buffer.concat([
    SIGNATURE,
    ihdr(width, height),
    chunk("IDAT", pixels(width, height, rgb)),
    chunk("IEND", Buffer.alloc(0)),
  ]);

/**
 * A PNG that says it is `width`×`height` but whose pixels stop after a few
 * bytes: the size reads, decoding fails. Large by default so it passes the
 * print-quality check and reaches the decode.
 */
export const unreadablePng = (width = 2400, height = 1800): Buffer => {
  const whole = solidPng(width, height);
  // Signature (8) + IHDR (25) + the first 24 bytes of the IDAT chunk.
  return whole.subarray(0, 8 + 25 + 24);
};
