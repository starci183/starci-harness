// dump-file.mts - the passphrase-encrypted container of `starci app db dump --passphrase-env` and `db restore`: one file a pod needs no age binary
// to write or read. The passphrase comes from an environment variable the caller names (never an argument, never printed); the key is scrypt of it
// with a salt of the file, and the payload is AES-256-GCM in chunks, each chunk authenticated with its position and a final flag, so a wrong
// passphrase, a flipped bit, a reordered chunk and a truncated file are all refused before any plaintext is used.
//
//   file    := MAGIC(10) logN(1) salt(16) noncePrefix(4) chunk*
//   chunk   := plainLength(u32 BE) final(u8) ciphertext(plainLength) tag(16)      nonce = noncePrefix || counter(u64 BE); aad = header || counter || final
//   payload := entry* end                                                         entry = nameLength(u16 BE) name size(u64 BE) bytes; end = nameLength 0
import fs from 'node:fs';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { failure, refusal } from '../stack/errors.mjs';

/** The first bytes of every encrypted dump; the digit is the container version. */
export const MAGIC = Buffer.from('STARCIDB1\n', 'ascii');
/** The scrypt cost (log2 N) the writer uses; the reader takes it from the header, within READ_LOG_N. */
const LOG_N = 15;
const READ_LOG_N = { min: 14, max: 20 } as const;
const SALT = 16;
const PREFIX = 4;
const TAG = 16;
const HEADER = MAGIC.length + 1 + SALT + PREFIX;
/** The plaintext size of one chunk. */
export const CHUNK = 1024 * 1024;
/** The shortest passphrase a dump accepts. */
export const MIN_PASSPHRASE = 12;

/** The passphrase the environment variable `name` holds, or the refusal that names the variable (never its value). */
export function passphraseFrom(env: Readonly<Record<string, string | undefined>>, name: string | undefined): string {
  if (name === undefined || !/^[A-Z][A-Z0-9_]*$/u.test(name)) throw refusal('DB_PASSPHRASE_ENV', '--passphrase-env must name an UPPER_CASE environment variable that holds the passphrase');
  const value = env[name];
  if (typeof value !== 'string' || value === '') throw refusal('DB_PASSPHRASE_MISSING', `${name} is not set`);
  if (value.length < MIN_PASSPHRASE) throw refusal('DB_PASSPHRASE_WEAK', `${name} holds fewer than ${MIN_PASSPHRASE} characters`);
  return value;
}

const keyOf = (passphrase: string, salt: Buffer, logN: number): Buffer => scryptSync(passphrase, salt, 32, { N: 2 ** logN, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });

function nonceOf(prefix: Buffer, counter: number): Buffer {
  const nonce = Buffer.alloc(12);
  prefix.copy(nonce, 0);
  nonce.writeBigUInt64BE(BigInt(counter), PREFIX);
  return nonce;
}

function aadOf(header: Buffer, counter: number, final: boolean): Buffer {
  const tail = Buffer.alloc(9);
  tail.writeBigUInt64BE(BigInt(counter), 0);
  tail.writeUInt8(final ? 1 : 0, 8);
  return Buffer.concat([header, tail]);
}

/** One file entry of a payload: its name inside the container and the file whose bytes it carries. */
export interface PayloadEntry { name: string; file: string }

/** Writes `entries` (small names, any size) into `output` encrypted with `passphrase`; returns the bytes written. */
export function writeEncrypted(output: string, passphrase: string, entries: readonly PayloadEntry[]): number {
  const salt = randomBytes(SALT);
  const prefix = randomBytes(PREFIX);
  const header = Buffer.concat([MAGIC, Buffer.from([LOG_N]), salt, prefix]);
  const key = keyOf(passphrase, salt, LOG_N);
  const fd = fs.openSync(output, 'w', 0o600);
  let counter = 0;
  let pending: Buffer = Buffer.alloc(0);
  let bytes = 0;
  const emit = (plain: Buffer, final: boolean): void => {
    const cipher = createCipheriv('aes-256-gcm', key, nonceOf(prefix, counter), { authTagLength: TAG });
    cipher.setAAD(aadOf(header, counter, final));
    const body = Buffer.concat([cipher.update(plain), cipher.final()]);
    const head = Buffer.alloc(5);
    head.writeUInt32BE(plain.length, 0);
    head.writeUInt8(final ? 1 : 0, 4);
    for (const part of [head, body, cipher.getAuthTag()]) bytes += fs.writeSync(fd, part);
    counter += 1;
  };
  // Data is held one chunk behind, so the last chunk written is the one that carries the final flag.
  const push = (data: Buffer): void => {
    pending = pending.length === 0 ? data : Buffer.concat([pending, data]);
    while (pending.length > CHUNK) { emit(pending.subarray(0, CHUNK), false); pending = pending.subarray(CHUNK); }
  };
  try {
    bytes += fs.writeSync(fd, header);
    for (const entry of entries) {
      const name = Buffer.from(entry.name, 'utf8');
      const size = fs.statSync(entry.file).size;
      const head = Buffer.alloc(2 + name.length + 8);
      head.writeUInt16BE(name.length, 0);
      name.copy(head, 2);
      head.writeBigUInt64BE(BigInt(size), 2 + name.length);
      push(head);
      const input = fs.openSync(entry.file, 'r');
      try {
        const buffer = Buffer.alloc(CHUNK);
        let read: number;
        while ((read = fs.readSync(input, buffer, 0, buffer.length, null)) > 0) push(Buffer.from(buffer.subarray(0, read)));
      } finally { fs.closeSync(input); }
    }
    push(Buffer.from([0, 0]));
    emit(pending, true);
  } finally { fs.closeSync(fd); }
  return bytes;
}

/** What a file is, judged by its first bytes only: true for an encrypted dump of this container. */
export function isEncryptedDump(file: string): boolean {
  const fd = fs.openSync(file, 'r');
  try {
    const head = Buffer.alloc(MAGIC.length);
    return fs.readSync(fd, head, 0, head.length, 0) === head.length && head.equals(MAGIC);
  } finally { fs.closeSync(fd); }
}

const readExactly = (fd: number, length: number): Buffer | null => {
  const buffer = Buffer.alloc(length);
  let got = 0;
  while (got < length) {
    const read = fs.readSync(fd, buffer, got, length - got, null);
    if (read === 0) return got === 0 ? null : Buffer.alloc(0);
    got += read;
  }
  return buffer;
};

/** Parses the entry stream of a payload as it is decrypted, writing each entry to `<directory>/<its name>`; names are plain file names. */
class EntrySink {
  private buffer: Buffer = Buffer.alloc(0);
  private fd: number | null = null;
  private left = 0n;
  private done = false;
  readonly names: string[] = [];
  private readonly directory: string;
  constructor(directory: string) { this.directory = directory; }

  push(data: Buffer): void {
    this.buffer = this.buffer.length === 0 ? data : Buffer.concat([this.buffer, data]);
    for (;;) {
      if (this.done) { if (this.buffer.length > 0) throw failure('DB_DUMP_CORRUPT', 'data follows the end of the dump'); return; }
      if (this.fd !== null) {
        const take = Number(this.left < BigInt(this.buffer.length) ? this.left : BigInt(this.buffer.length));
        if (take > 0) { fs.writeSync(this.fd, this.buffer, 0, take); this.buffer = this.buffer.subarray(take); this.left -= BigInt(take); }
        if (this.left > 0n) return;
        fs.closeSync(this.fd);
        this.fd = null;
        continue;
      }
      if (this.buffer.length < 2) return;
      const length = this.buffer.readUInt16BE(0);
      if (length === 0) { this.buffer = this.buffer.subarray(2); this.done = true; continue; }
      if (this.buffer.length < 2 + length + 8) return;
      const name = this.buffer.subarray(2, 2 + length).toString('utf8');
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(name) || this.names.includes(name)) throw failure('DB_DUMP_CORRUPT', 'the dump holds an entry with an invalid or repeated name');
      this.left = this.buffer.readBigUInt64BE(2 + length);
      this.buffer = this.buffer.subarray(2 + length + 8);
      this.names.push(name);
      this.fd = fs.openSync(`${this.directory}/${name}`, 'w', 0o600);
    }
  }

  finish(): string[] {
    if (!this.done || this.fd !== null) throw failure('DB_DUMP_CORRUPT', 'the dump ends inside an entry');
    return this.names;
  }

  abort(): void { if (this.fd !== null) { fs.closeSync(this.fd); this.fd = null; } }
}

/**
 * Decrypts `file` with `passphrase` into plain files under `directory` and returns their names. A wrong passphrase is DB_PASSPHRASE_WRONG (the first
 * chunk's tag does not verify; a damaged first chunk reads the same), any later damage, a missing final chunk or trailing bytes is DB_DUMP_CORRUPT, and a
 * file that is not of this container is DB_DUMP_FORMAT. Plaintext is written only after its chunk verified.
 */
export function readEncrypted(file: string, passphrase: string, directory: string): string[] {
  const fd = fs.openSync(file, 'r');
  const sink = new EntrySink(directory);
  try {
    const header = readExactly(fd, HEADER);
    if (header === null || header.length !== HEADER || !header.subarray(0, MAGIC.length).equals(MAGIC)) throw refusal('DB_DUMP_FORMAT', 'the file is not an encrypted dump of starci app db dump --passphrase-env');
    const logN = header.readUInt8(MAGIC.length);
    if (logN < READ_LOG_N.min || logN > READ_LOG_N.max) throw refusal('DB_DUMP_FORMAT', 'the dump names a key cost outside the accepted range');
    const salt = header.subarray(MAGIC.length + 1, MAGIC.length + 1 + SALT);
    const prefix = header.subarray(MAGIC.length + 1 + SALT);
    const key = keyOf(passphrase, salt, logN);
    for (let counter = 0, final = false; !final; counter += 1) {
      const head = readExactly(fd, 5);
      if (head === null || head.length !== 5) throw failure('DB_DUMP_CORRUPT', 'the dump is truncated');
      const length = head.readUInt32BE(0);
      final = head.readUInt8(4) === 1;
      if (length > CHUNK) throw failure('DB_DUMP_CORRUPT', 'a chunk of the dump is larger than any writer makes');
      const body = readExactly(fd, length + TAG);
      if (body === null || body.length !== length + TAG) throw failure('DB_DUMP_CORRUPT', 'the dump is truncated');
      const decipher = createDecipheriv('aes-256-gcm', key, nonceOf(prefix, counter), { authTagLength: TAG });
      decipher.setAAD(aadOf(header, counter, final));
      decipher.setAuthTag(body.subarray(length));
      let plain: Buffer;
      try { plain = Buffer.concat([decipher.update(body.subarray(0, length)), decipher.final()]); }
      catch { throw counter === 0 ? refusal('DB_PASSPHRASE_WRONG', 'the passphrase does not open this dump (or its first chunk is damaged)') : failure('DB_DUMP_CORRUPT', 'a chunk of the dump failed its authentication'); }
      sink.push(plain);
    }
    if (readExactly(fd, 1) !== null) throw failure('DB_DUMP_CORRUPT', 'bytes follow the last chunk of the dump');
    return sink.finish();
  } catch (error) {
    sink.abort();
    throw error;
  } finally { fs.closeSync(fd); }
}
