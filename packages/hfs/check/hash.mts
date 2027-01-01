// hash.mts - content hashes of the image artifacts (artifact-key.mts). A hash is the sha256 of the bytes with CRLF turned into LF for text files, so a
// Windows checkout and a Linux CI runner hash one commit alike. Text is git's own test: no NUL in the first 8000 bytes.
import { createHash } from 'node:crypto';

const BINARY_PROBE = 8000;

/** Whether `bytes` is text by git's test: no NUL in the first 8000 bytes. */
function isText(bytes: Uint8Array): boolean {
  const end = Math.min(bytes.length, BINARY_PROBE);
  for (let i = 0; i < end; i += 1) if (bytes[i] === 0) return false;
  return true;
}

/** `bytes` with every CRLF turned into LF; a lone CR is kept. */
function normaliseNewlines(bytes: Uint8Array): Uint8Array {
  let crlf = 0;
  for (let i = 0; i + 1 < bytes.length; i += 1) if (bytes[i] === 0x0d && bytes[i + 1] === 0x0a) crlf += 1;
  if (crlf === 0) return bytes;
  const out = new Uint8Array(bytes.length - crlf);
  let at = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] === 0x0d && bytes[i + 1] === 0x0a) continue;
    out[at] = bytes[i] ?? 0;
    at += 1;
  }
  return out;
}

/** The sha256 (hex) of a text, newline-normalised. */
export function hashText(text: string): string {
  const bytes = Buffer.from(text, 'utf8');
  return createHash('sha256').update(isText(bytes) ? normaliseNewlines(bytes) : bytes).digest('hex');
}

/**
 * One digest over named parts, order-independent and unambiguous: the parts are sorted by name and each contributes
 * `name NUL hash NUL`, so no two different part sets share a digest by concatenation.
 */
export function combineHashes(parts: Readonly<Record<string, string>>): string {
  const h = createHash('sha256');
  for (const name of Object.keys(parts).sort()) h.update(`${name}\0${parts[name] ?? ''}\0`);
  return h.digest('hex');
}
