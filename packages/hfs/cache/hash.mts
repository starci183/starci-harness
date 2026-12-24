// hash.mts - content hashes of the cache. A hash is the sha256 of the bytes with CRLF turned into LF for text files, so a
// Windows checkout and a Linux CI runner hash one commit alike. Text is git's own test: no NUL in the first 8000 bytes.
import { createHash } from 'node:crypto';
import fs from 'node:fs';

const BINARY_PROBE = 8000;

/** Whether `bytes` is text by git's test: no NUL in the first 8000 bytes. */
export function isText(bytes: Uint8Array): boolean {
  const end = Math.min(bytes.length, BINARY_PROBE);
  for (let i = 0; i < end; i += 1) if (bytes[i] === 0) return false;
  return true;
}

/** `bytes` with every CRLF turned into LF; a lone CR is kept. */
export function normaliseNewlines(bytes: Uint8Array): Uint8Array {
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

/** The sha256 (hex) of `bytes`, newline-normalised when they are text. */
export function hashBytes(bytes: Uint8Array): string {
  return createHash('sha256').update(isText(bytes) ? normaliseNewlines(bytes) : bytes).digest('hex');
}

/** The sha256 (hex) of a text, newline-normalised. */
export function hashText(text: string): string {
  return hashBytes(Buffer.from(text, 'utf8'));
}

/** What `hashFile` reads through, a part of a file at a time. A run hashes every tracked file several times over; a buffer per file is hundreds of MB outside the heap before the
 * collector looks at them. Its first byte is kept for a CR that ended the part before. */
const PART = Buffer.allocUnsafeSlow(1024 * 1024);

/** Turns every CRLF of `bytes` into LF in place and answers the part of it that is left. */
function withoutCrlf(bytes: Uint8Array): Uint8Array {
  let at = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] === 0x0d && bytes[i + 1] === 0x0a) continue;
    bytes[at] = bytes[i] ?? 0;
    at += 1;
  }
  return bytes.subarray(0, at);
}

/** The hash of the file at `absolute`, as `hashBytes` of its bytes, or undefined when it cannot be read (absent, a directory, a race). */
export function hashFile(absolute: string): string | undefined {
  let fd: number | undefined;
  try {
    fd = fs.openSync(absolute, 'r');
    const hash = createHash('sha256');
    let text: boolean | undefined;
    let carried = false;
    for (;;) {
      const read = fs.readSync(fd, PART, 1, PART.length - 1, null);
      if (read === 0) break;
      if (carried) PART[0] = 0x0d;
      let bytes: Uint8Array = PART.subarray(carried ? 0 : 1, read + 1);
      text ??= isText(bytes);
      // A CR at the end may be half of a CRLF: the next part says.
      carried = text && bytes.at(-1) === 0x0d;
      if (carried) bytes = bytes.subarray(0, -1);
      hash.update(text ? withoutCrlf(bytes) : bytes);
    }
    if (carried) hash.update('\r');
    return hash.digest('hex');
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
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
