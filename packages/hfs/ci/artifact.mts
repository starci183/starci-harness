// artifact.mts - `starci app artifact key --kind <image|chart> --name <name> ...`: the content key of one built artifact (cache/artifact-key.mts), printed alone on stdout so the app's CI can
// put it in a tag (`in-<key>`) and a label. An image's inputs are derived from its Dockerfile (cache/image-inputs.mts: the COPY/ADD sources, .dockerignore, the lockfiles, the pinned base
// digests); a chart's are the files of its folder (its Chart.lock among them). `--part name=value` adds a named part (the platforms, the builder kind, the image digests a chart names);
// `--build-args-file` is the file of `KEY=VALUE` lines the image is built with (hashed, never printed). A refusal prints its code and message on stderr and exits 1, and the workflow builds
// without a key; a usage error exits 2.
import fs from 'node:fs';
import path from 'node:path';
import { artifactKey, blobIds, ARTIFACT_KEY_FORMAT } from '../cache/artifact-key.mjs';
import { hashText } from '../cache/hash.mjs';
import { folderFiles, imageInputs, ImageInputsError } from '../cache/image-inputs.mjs';

export const USAGE = 'usage: starci app artifact key --kind image --name <image> --file <Dockerfile> [--context <dir>] [--build-args-file <file>] [--part <name=value>]... [--json] [--cwd <dir>] | starci app artifact key --kind chart --name <chart> --path <chart folder> [--part <name=value>]... [--json] [--cwd <dir>]';

const NAME = /^[a-z][a-z0-9-]*$/u;
const PART = /^([a-z][a-z0-9-]*)=(.*)$/su;

/** The parsed flags of `artifact key`. */
interface KeyOptions { kind: 'image' | 'chart'; name: string; file?: string; context?: string; path?: string; buildArgsFile?: string; parts: Map<string, string>; json: boolean; cwd?: string }

class UsageFailure extends Error {}

function parse(argv: readonly string[]): KeyOptions {
  const [verb, ...rest] = argv;
  if (verb !== 'key') throw new UsageFailure(USAGE);
  const found: Partial<Record<'kind' | 'name' | 'file' | 'context' | 'path' | 'build-args-file' | 'cwd', string>> = {};
  const parts = new Map<string, string>();
  let json = false;
  for (let at = 0; at < rest.length; at += 1) {
    const arg = rest[at] as string;
    if (arg === '--json') { json = true; continue; }
    const flag = /^--([a-z-]+)$/u.exec(arg)?.[1];
    if (flag === undefined || !['kind', 'name', 'file', 'context', 'path', 'build-args-file', 'cwd', 'part'].includes(flag)) throw new UsageFailure(`unknown argument ${arg}; ${USAGE}`);
    const value = rest[at + 1];
    if (value === undefined || value.startsWith('--')) throw new UsageFailure(`${arg} needs a value; ${USAGE}`);
    at += 1;
    if (flag === 'part') {
      const match = PART.exec(value);
      if (match === null || parts.has(match[1] as string)) throw new UsageFailure(`--part takes a distinct name=value; ${USAGE}`);
      parts.set(match[1] as string, match[2] as string);
    } else {
      if (found[flag as keyof typeof found] !== undefined) throw new UsageFailure(`${arg} is given twice; ${USAGE}`);
      found[flag as keyof typeof found] = value;
    }
  }
  const { kind, name } = found;
  if ((kind !== 'image' && kind !== 'chart') || name === undefined || !NAME.test(name)) throw new UsageFailure(`--kind image|chart and --name <name> are required; ${USAGE}`);
  if (kind === 'image' && (found.file === undefined || found.path !== undefined)) throw new UsageFailure(`an image takes --file <Dockerfile> (and no --path); ${USAGE}`);
  if (kind === 'chart' && (found.path === undefined || found.file !== undefined || found.context !== undefined || found['build-args-file'] !== undefined)) throw new UsageFailure(`a chart takes --path <folder> only; ${USAGE}`);
  return {
    kind, name, parts, json,
    ...(found.file === undefined ? {} : { file: found.file }), ...(found.context === undefined ? {} : { context: found.context }), ...(found.path === undefined ? {} : { path: found.path }),
    ...(found['build-args-file'] === undefined ? {} : { buildArgsFile: found['build-args-file'] }), ...(found.cwd === undefined ? {} : { cwd: found.cwd }),
  };
}

/** The `KEY=VALUE` lines of a build-args file: the map, and its digest (order- and newline-independent) as a part. */
function readBuildArgs(file: string): { args: Map<string, string>; digest: string } {
  const lines = fs.readFileSync(file, 'utf8').replace(/\r\n/gu, '\n').split('\n').filter((line) => line !== '');
  const args = new Map<string, string>();
  for (const line of lines) { const eq = line.indexOf('='); if (eq > 0) args.set(line.slice(0, eq), line.slice(eq + 1)); }
  return { args, digest: hashText([...lines].sort().join('\n')) };
}

/** The folders an artifact reads, by file count (the first two path segments), largest first: what `--json` shows so a key that moves too often can be traced to the COPY behind it. */
function readsOf(files: readonly string[]): Record<string, number> {
  const counts = new Map<string, number>();
  for (const file of files) { const folder = file.split('/').slice(0, 2).join('/'); counts.set(folder, (counts.get(folder) ?? 0) + 1); }
  return Object.fromEntries([...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12));
}

/** `starci app artifact key`: prints the key (or, with --json, the key and what it was made of: file count, bases, part names; never a build-arg value). */
export async function artifactMain(argv: string[], { cwd = process.cwd(), stdout = (text: string): unknown => process.stdout.write(text), stderr = (text: string): unknown => process.stderr.write(text) }: { cwd?: string; stdout?: (text: string) => unknown; stderr?: (text: string) => unknown } = {}): Promise<number> {
  let options: KeyOptions;
  try { options = parse(argv); } catch (error) { stderr(`${(error as Error).message}\n`); return 2; }
  const root = path.resolve(cwd, options.cwd ?? '.');
  try {
    const ids = blobIds(root);
    const parts: Record<string, string> = Object.fromEntries(options.parts);
    let files: Record<string, string>;
    let bases: string[] = [];
    if (options.kind === 'image') {
      const built = options.buildArgsFile === undefined ? { args: new Map<string, string>(), digest: '' } : readBuildArgs(path.resolve(root, options.buildArgsFile));
      const inputs = imageInputs({ root, dockerfile: options.file as string, ...(options.context === undefined ? {} : { context: options.context }), ids, buildArgs: built.args });
      files = inputs.files;
      bases = inputs.bases;
      parts['bases'] = inputs.bases.join('\n');
      parts['build-args'] = built.digest;
      parts['syntax'] = inputs.syntax;
    } else {
      files = folderFiles(options.path as string, ids);
      if (Object.keys(files).length === 0) throw new ImageInputsError('ARTIFACT_KEY_UNREADABLE', `${options.path as string} holds no tracked file`);
    }
    const key = artifactKey({ kind: options.kind, name: options.name, files, parts });
    if (options.json) stdout(`${JSON.stringify({ format: ARTIFACT_KEY_FORMAT, key, kind: options.kind, name: options.name, files: Object.keys(files).length, reads: readsOf(Object.keys(files)), bases, parts: Object.keys(parts).sort() }, null, 2)}\n`);
    else stdout(`${key}\n`);
    return 0;
  } catch (error) {
    stderr(`${error instanceof ImageInputsError ? error.code : 'ARTIFACT_KEY_FAILED'}: ${(error as Error).message}\n`);
    return 1;
  }
}
