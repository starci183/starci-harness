// k3s-pack.mts - packs the chart and the value files of a k3s deploy into one gzip'd ustar archive, in memory, so the deploy ships them over the one SSH
// session as base64 on stdin (`base64 -d | tar -xz`), with no scp and no file left on the operator machine. Only regular files are packed (a symlink is
// refused), in sorted order with a fixed mtime, so the same tree always packs to the same bytes.
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { refusal } from './errors.mjs';

const BLOCK = 512;

/** One file of the archive: its path inside the archive (forward slashes) and its bytes. */
export interface PackFile { name: string; data: Buffer }

/** Every regular file below `directory`, as archive paths below `prefix`, sorted; a symlink or a special file is refused. */
export function filesBelow(directory: string, prefix: string): PackFile[] {
  const out: PackFile[] = [];
  const walk = (dir: string, at: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const file = path.join(dir, entry.name);
      const name = `${at}/${entry.name}`;
      if (entry.isSymbolicLink()) throw refusal('STACK_K3S_PACK', `${name} is a symlink: the chart ships regular files only`);
      if (entry.isDirectory()) walk(file, name);
      else if (entry.isFile()) out.push({ name, data: fs.readFileSync(file) });
      else throw refusal('STACK_K3S_PACK', `${name} is not a regular file`);
    }
  };
  walk(directory, prefix);
  return out;
}

const octal = (value: number, width: number): string => `${value.toString(8).padStart(width - 1, '0')}\0`;

/** ustar splits a long path into prefix (up to 155) and name (up to 100) at a slash. */
function splitName(name: string): { prefix: string; base: string } {
  if (name.length <= 100) return { prefix: '', base: name };
  for (let at = name.indexOf('/'); at !== -1; at = name.indexOf('/', at + 1)) {
    if (name.length - at - 1 <= 100 && at <= 155) return { prefix: name.slice(0, at), base: name.slice(at + 1) };
  }
  throw refusal('STACK_K3S_PACK', `${name} is too long for the archive`);
}

function header(file: PackFile): Buffer {
  const { prefix, base } = splitName(file.name);
  const block = Buffer.alloc(BLOCK);
  block.write(base, 0, 'utf8');
  block.write(octal(0o644, 8), 100, 'ascii');
  block.write(octal(0, 8), 108, 'ascii');
  block.write(octal(0, 8), 116, 'ascii');
  block.write(octal(file.data.length, 12), 124, 'ascii');
  block.write(octal(0, 12), 136, 'ascii');
  block.write('        ', 148, 'ascii');
  block.write('0', 156, 'ascii');
  block.write('ustar\0', 257, 'ascii');
  block.write('00', 263, 'ascii');
  block.write(prefix, 345, 'utf8');
  const sum = block.reduce((total, byte) => total + byte, 0);
  block.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
  return block;
}

/** The gzip'd ustar archive of `files`, as base64 (one line, no wrapping). */
export function packBase64(files: readonly PackFile[]): string {
  const parts: Buffer[] = [];
  for (const file of files) {
    parts.push(header(file), file.data);
    const rest = file.data.length % BLOCK;
    if (rest !== 0) parts.push(Buffer.alloc(BLOCK - rest));
  }
  parts.push(Buffer.alloc(BLOCK * 2));
  return gzipSync(Buffer.concat(parts), { level: 9 }).toString('base64');
}
