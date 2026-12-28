import { lookup } from 'dns/promises';
import { isIP } from 'net';

// Checks a finished PDF that an AI sends for a CV, either as base64 or as an
// https link to download once. Only real PDFs up to 3 MB are kept.

export const MAX_PDF_BYTES = 3 * 1024 * 1024;

export function checkPdf(bytes: Buffer): string | null {
  if (bytes.length === 0) return 'The PDF is empty.';
  if (bytes.length > MAX_PDF_BYTES) return 'The PDF is larger than 3 MB.';
  if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') return 'The file is not a PDF.';
  if (!bytes.subarray(Math.max(0, bytes.length - 2048)).toString('latin1').includes('%%EOF')) return 'The PDF looks cut off.';
  if (/\/(JavaScript|JS|Launch|EmbeddedFile)\b/.test(bytes.toString('latin1'))) return 'The PDF contains scripts or embedded files, which job sites reject.';
  return null;
}

export function pdfFromBase64(value: string): Buffer {
  const clean = value.replace(/^data:application\/pdf;base64,/i, '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(clean)) throw new Error('pdfBase64 is not valid base64.');
  if (clean.length > Math.ceil((MAX_PDF_BYTES * 4) / 3) + 4) throw new Error('The PDF is larger than 3 MB.');
  return Buffer.from(clean, clean.includes('-') || clean.includes('_') ? 'base64url' : 'base64');
}

function isPrivateAddress(address: string): boolean {
  if (isIP(address) === 6) {
    const a = address.toLowerCase();
    if (a === '::1' || a === '::' || a.startsWith('fc') || a.startsWith('fd') || a.startsWith('fe80')) return true;
    const mapped = a.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return mapped ? isPrivateAddress(mapped[1]) : false;
  }
  const [a, b] = address.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/** Downloads a PDF from a public https address, without following redirects. */
export async function pdfFromUrl(value: string): Promise<Buffer> {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('pdfUrl is not a valid address.');
  }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('pdfUrl must be a public https address.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((r) => r.address);
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) throw new Error('pdfUrl must be a public https address.');

  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!res.ok || !res.body) throw new Error(`The PDF could not be downloaded (${res.status}).`);
  if (Number(res.headers.get('content-length') || 0) > MAX_PDF_BYTES) throw new Error('The PDF is larger than 3 MB.');

  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = res.body.getReader();
  while (true) {
    const { done, value: chunk } = await reader.read();
    if (done) break;
    size += chunk.length;
    if (size > MAX_PDF_BYTES) {
      await reader.cancel();
      throw new Error('The PDF is larger than 3 MB.');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
