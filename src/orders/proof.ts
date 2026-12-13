import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';

export type ProofMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';

/** Detect the real type from magic bytes. The client-sent MIME type and file name are never trusted. */
export function detectMime(buf: Buffer): ProofMime | null {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  return null;
}

const PDF_DENY = ['/JavaScript', '/JS', '/Launch', '/EmbeddedFile', '/OpenAction', '/AA '];

/** Validates and sanitises an uploaded proof. Images are re-encoded (this strips EXIF/GPS metadata). */
export async function sanitiseProof(buf: Buffer): Promise<{ data: Buffer; mime: ProofMime }> {
  const mime = detectMime(buf);
  if (!mime) throw new BadRequestException('Proof must be a JPG, PNG, WEBP or PDF file');
  if (mime === 'application/pdf') {
    const text = buf.toString('latin1');
    if (PDF_DENY.some((t) => text.includes(t))) throw new BadRequestException('This PDF contains active content and cannot be accepted. Upload a screenshot instead.');
    return { data: buf, mime };
  }
  try {
    let p = sharp(buf, { limitInputPixels: 60_000_000, failOn: 'error' }).rotate().resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true });
    p = mime === 'image/jpeg' ? p.jpeg({ quality: 88 }) : mime === 'image/png' ? p.png() : p.webp({ quality: 88 });
    return { data: await p.toBuffer(), mime };
  } catch {
    throw new BadRequestException('That image could not be read. Try a different screenshot.');
  }
}
