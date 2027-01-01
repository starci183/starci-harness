// image-inputs.mts - what one image is made from, derived from its Dockerfile and never listed by hand: the Dockerfile itself, every file of the build context that a COPY or an ADD
// (or a bind mount of a RUN) reads, with the .dockerignore respected (a lockfile only when one of them reads it), and the digest of every base image the stages start FROM. The key of the image
// (check/artifact-key.mts) is built over these, so an edit to a file the build reads changes it and an edit to one it never reads does not. A Dockerfile this reader cannot judge
// (a base image not pinned by digest, a COPY path it cannot resolve, an ADD of a URL) is refused with a code, never guessed: the caller then builds the image and keeps no key.
import fs from 'node:fs';
import path from 'node:path';
import { hashText } from './hash.mjs';

/** A Dockerfile whose inputs cannot be derived with certainty: the code says why, the message names the line. */
export class ImageInputsError extends Error {
  readonly code: 'ARTIFACT_KEY_BASE_UNPINNED' | 'ARTIFACT_KEY_REMOTE_ADD' | 'ARTIFACT_KEY_UNREADABLE' | 'ARTIFACT_KEY_CONTEXT_ESCAPE';
  constructor(code: ImageInputsError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

/** What an image is made from: its files (path -> blob id), the base images (each `name@sha256:<digest>`) and the frontend named by a `# syntax=` directive (or ''). */
export interface ImageInputs {
  readonly files: Record<string, string>;
  readonly bases: string[];
  readonly syntax: string;
}

/** One Dockerfile instruction: its upper-cased name and its text after the name, a continued line joined and a heredoc body dropped. */
export interface Instruction { name: string; text: string; line: number }

/** The instructions of a Dockerfile text (line continuations joined, comments and heredoc bodies dropped) and its `# syntax=` directive. */
export function parseDockerfile(source: string): { instructions: Instruction[]; syntax: string } {
  const rows = source.replace(/\r\n/gu, '\n').split('\n');
  let escape = '\\';
  let syntax = '';
  // Parser directives are the comment lines at the top: `# syntax=...`, `# escape=...`.
  for (const row of rows) {
    const directive = /^#\s*([a-z]+)\s*=\s*(\S+)\s*$/iu.exec(row.trim());
    if (directive === null) break;
    if ((directive[1] as string).toLowerCase() === 'syntax') syntax = directive[2] as string;
    if ((directive[1] as string).toLowerCase() === 'escape') escape = directive[2] as string;
  }
  const instructions: Instruction[] = [];
  for (let at = 0; at < rows.length; at += 1) {
    const first = (rows[at] as string).trim();
    if (first === '' || first.startsWith('#')) continue;
    const start = at;
    let joined = '';
    let row = rows[at] as string;
    for (;;) {
      const trimmed = row.trimEnd();
      if (trimmed.endsWith(escape)) {
        joined += `${trimmed.slice(0, -1)} `;
        at += 1;
        // A comment line inside a continued instruction is dropped; a missing next line ends it.
        while (at < rows.length && (rows[at] as string).trim().startsWith('#')) at += 1;
        if (at >= rows.length) break;
        row = rows[at] as string;
      } else {
        joined += trimmed;
        break;
      }
    }
    const match = /^\s*([A-Za-z]+)\s*(.*)$/su.exec(joined);
    if (match === null) continue;
    const name = (match[1] as string).toUpperCase();
    const text = (match[2] as string).trim();
    instructions.push({ name, text, line: start + 1 });
    // A heredoc (`RUN <<EOF`, `COPY <<EOF /dest`) owns the lines up to its terminator.
    for (const here of text.matchAll(/<<-?(["']?)([A-Za-z_][A-Za-z0-9_]*)\1/gu)) {
      const stripTabs = text.slice(here.index, here.index + 3) === '<<-';
      for (at += 1; at < rows.length; at += 1) {
        const body = rows[at] as string;
        if ((stripTabs ? body.replace(/^\t+/u, '') : body) === here[2]) break;
      }
    }
  }
  return { instructions, syntax };
}

/** The words of an instruction's arguments: whitespace separated, `"` and `'` quoting kept together (the quotes dropped); a JSON array is its strings. */
export function words(text: string): string[] {
  if (text.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) return parsed as string[];
    } catch { /* not JSON: the shell form follows */ }
  }
  const out: string[] = [];
  let current = '';
  let quote = '';
  let open = false;
  for (const char of text) {
    if (quote !== '') { if (char === quote) quote = ''; else current += char; continue; }
    if (char === '"' || char === "'") { quote = char; open = true; continue; }
    if (/\s/u.test(char)) { if (open || current !== '') out.push(current); current = ''; open = false; continue; }
    current += char;
  }
  if (open || current !== '') out.push(current);
  return out;
}

/** `text` with `$VAR`, `${VAR}`, `${VAR:-default}`, `${VAR-default}` and `${VAR:+alt}` replaced from `vars`; an unset variable is empty, as the builder reads it. */
export function expand(text: string, vars: ReadonlyMap<string, string>): string {
  return text.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?:(:?[-+])([^}]*))?\}|\$([A-Za-z_][A-Za-z0-9_]*)/gu, (_all, braced: string | undefined, op: string | undefined, word: string | undefined, bare: string | undefined) => {
    const name = braced ?? bare ?? '';
    const value = vars.get(name);
    if (op === undefined) return value ?? '';
    const empty = value === undefined || (op.startsWith(':') && value === '');
    if (op.endsWith('-')) return empty ? expand(word ?? '', vars) : (value as string);
    return empty ? '' : expand(word ?? '', vars);
  });
}

/** A glob (`*`, `**`, `?`, `[...]`) as a regular expression over a whole forward-slash path; `*` and `?` stop at a slash, `**` does not. */
export function globToRegExp(pattern: string): RegExp {
  let out = '^';
  for (let at = 0; at < pattern.length; at += 1) {
    const char = pattern[at] as string;
    if (char === '*') {
      if (pattern[at + 1] === '*') {
        at += 1;
        if (pattern[at + 1] === '/') { at += 1; out += '(?:.*/)?'; } else out += '.*';
      } else out += '[^/]*';
    } else if (char === '?') out += '[^/]';
    else if (char === '[') {
      const close = pattern.indexOf(']', at + 1);
      if (close < 0) out += '\\[';
      else { out += `[${pattern.slice(at + 1, close).replace(/^[!^]/u, '^').replaceAll('\\', '\\\\')}]`; at = close; }
    } else out += char.replace(/[.+^${}()|\\]/gu, '\\$&');
  }
  return new RegExp(`${out}$`, 'u');
}

/** One .dockerignore line: the glob it names, whether it re-includes (`!`). */
interface IgnoreRule { match: RegExp; exclusion: boolean }

/** The rules of a .dockerignore text (comments and blank lines dropped; a leading `/` and a trailing `/` are not part of a pattern, as the builder reads them). */
export function ignoreRules(text: string): IgnoreRule[] {
  const rules: IgnoreRule[] = [];
  for (const raw of text.replace(/\r\n/gu, '\n').split('\n')) {
    let line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const exclusion = line.startsWith('!');
    if (exclusion) line = line.slice(1).trim();
    line = path.posix.normalize(line.replace(/^\/+/u, '').replace(/\/+$/u, ''));
    if (line === '' || line === '.') continue;
    rules.push({ match: globToRegExp(line), exclusion });
  }
  return rules;
}

/** Whether the rules leave `file` out of the context: the last rule that matches the file or one of its parent folders decides. */
export function isIgnored(rules: readonly IgnoreRule[], file: string): boolean {
  const parents: string[] = [];
  for (let dir = path.posix.dirname(file); dir !== '.' && dir !== '/'; dir = path.posix.dirname(dir)) parents.push(dir);
  let ignored = false;
  for (const rule of rules) if (rule.match.test(file) || parents.some((parent) => rule.match.test(parent))) ignored = !rule.exclusion;
  return ignored;
}

const normal = (value: string): string => path.posix.normalize(value.replaceAll('\\', '/'));

/** Where in the sorted `files` the first one stands that is not before `name`. */
const firstFrom = (files: readonly string[], name: string): number => {
  let low = 0, high = files.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if ((files[middle] as string) < name) low = middle + 1; else high = middle;
  }
  return low;
};
/** Where the files that begin with `start` stand in the sorted `files`: from, and up to. */
const rangeOf = (files: readonly string[], start: string): [number, number] => {
  const from = firstFrom(files, start);
  let to = from;
  while (to < files.length && (files[to] as string).startsWith(start)) to += 1;
  return [from, to];
};

/**
 * The context files a COPY/ADD source names, of the sorted `contextFiles`: `.` or a folder is every file below it, a glob its matches (and what is below a matching folder), a plain path that file.
 * Returns the matched paths, repository-relative (`contextDir` prefixed).
 */
function sourceFiles(source: string, contextDir: string, contextFiles: readonly string[]): string[] {
  const rel = normal(source).replace(/^\/+/u, '').replace(/^(?:\.\/)+/u, '');
  if (rel === '.' || rel === '') return [...contextFiles];
  if (rel.startsWith('../') || rel === '..') throw new ImageInputsError('ARTIFACT_KEY_CONTEXT_ESCAPE', `the source ${source} is outside the build context`);
  const folder = rel.replace(/\/+$/u, '');
  const wanted = /[*?[]/u.test(folder) ? globToRegExp(folder) : undefined;
  const prefix = contextDir === '.' ? '' : `${contextDir}/`;
  if (wanted === undefined) {
    const own = `${prefix}${folder}`, below = `${own}/`, files = contextFiles.slice(...rangeOf(contextFiles, below));
    return contextFiles[firstFrom(contextFiles, own)] === own ? [own, ...files] : files;
  }
  return contextFiles.filter((file) => {
    const inside = file.slice(prefix.length);
    // A glob matches the file, or a folder above it.
    for (let at = inside.length; at > 0; at = inside.lastIndexOf('/', at - 1)) if (wanted.test(inside.slice(0, at))) return true;
    return false;
  });
}

/** The flag value of `--name=value` among words, and the words without any `--flag`. */
function flagsOf(args: readonly string[]): { flags: Map<string, string>; rest: string[] } {
  const flags = new Map<string, string>();
  const rest: string[] = [];
  for (const arg of args) {
    const match = /^--([a-z-]+)(?:=(.*))?$/su.exec(arg);
    if (match === null || rest.length > 0) rest.push(arg); else flags.set(match[1] as string, match[2] ?? '');
  }
  return { flags, rest };
}

/** The `FROM` image of each stage, with the stage names, `ARG` defaults before the first FROM and `--build-arg` values applied; returns the pinned references. */
function baseImages(instructions: readonly Instruction[], buildArgs: ReadonlyMap<string, string>): string[] {
  const stages = new Set<string>();
  const globals = new Map<string, string>();
  const bases = new Set<string>();
  let seenFrom = false;
  for (const { name, text, line } of instructions) {
    if (name === 'ARG' && !seenFrom) {
      for (const word of words(text)) {
        const eq = word.indexOf('=');
        const key = eq < 0 ? word : word.slice(0, eq);
        const fallback = eq < 0 ? '' : expand(word.slice(eq + 1), globals);
        globals.set(key, buildArgs.get(key) ?? fallback);
      }
    }
    if (name !== 'FROM') continue;
    seenFrom = true;
    const { rest } = flagsOf(words(text));
    const reference = expand(rest[0] ?? '', globals);
    const as = /\bAS\s+(\S+)\s*$/iu.exec(text)?.[1];
    const earlier = reference === 'scratch' || stages.has(reference.toLowerCase());
    if (as !== undefined) stages.add(as.toLowerCase());
    if (earlier) continue;
    if (!/@sha256:[0-9a-f]{64}$/u.test(reference)) throw new ImageInputsError('ARTIFACT_KEY_BASE_UNPINNED', `Dockerfile line ${line}: the base image ${reference || '(empty after expanding its ARG)'} is not pinned by digest (name@sha256:<64 hex>); a tag moves, so no key is derived`);
    bases.add(reference);
  }
  return [...bases].sort();
}

/** What a Dockerfile reads from its build context: the files a COPY, an ADD or a bind mount brings in, and how the context was cut. */
export interface ContextReads {
  /** Every context file a COPY, an ADD or a `RUN --mount=type=bind` reads, repository-relative, sorted. */
  readonly copied: string[];
  /** The tracked files of the build context, the .dockerignore applied, repository-relative, sorted. */
  readonly contextFiles: string[];
  /** The .dockerignore that cut the context (`<Dockerfile>.dockerignore` or the context root's), or undefined. */
  readonly ignoreFile: string | undefined;
  /** Whether `file` (repository-relative) is outside the build context or left out of it by the .dockerignore. */
  readonly outside: (file: string) => boolean;
  /** The parsed instructions and the `# syntax=` directive of the Dockerfile. */
  readonly instructions: Instruction[];
  readonly syntax: string;
}

/** The build contexts already cut, by context folder and .dockerignore: Dockerfiles that share both share the cut (`contextReads`' `cuts`). */
export type ContextCuts = Map<string, { contextFiles: string[]; left: ReadonlySet<string> }>;

/**
 * The context files the Dockerfile `dockerfile` (repository-relative, forward slashes) reads, from the work tree at `root` and the repository's tracked
 * `files`: the one derivation of a COPY set, which the image key (`imageInputs`) and the input check (scripts/hfs/rules/stack/image-inputs.mts) both read.
 * `context` is the build context folder (default the repository root); `buildArgs` the build arguments the image is built with; `cuts` keeps the cut contexts
 * for the next Dockerfile of the same `files`.
 */
export function contextReads({ root, dockerfile, context = '.', files, buildArgs = new Map(), cuts }: { root: string; dockerfile: string; context?: string; files: readonly string[]; buildArgs?: ReadonlyMap<string, string>; cuts?: ContextCuts }): ContextReads {
  const contextDir = normal(context).replace(/\/+$/u, '') || '.';
  const dockerfilePath = normal(dockerfile);
  let source: string;
  try { source = fs.readFileSync(path.join(root, dockerfilePath), 'utf8'); } catch { throw new ImageInputsError('ARTIFACT_KEY_UNREADABLE', `${dockerfilePath} cannot be read`); }
  const { instructions, syntax } = parseDockerfile(source);
  const tracked = new Set(files);
  const inContext = (file: string): boolean => contextDir === '.' || file.startsWith(`${contextDir}/`);
  const relative = (file: string): string => (contextDir === '.' ? file : file.slice(contextDir.length + 1));
  // .dockerignore: `<Dockerfile>.dockerignore` beside the Dockerfile wins over the one at the context root.
  const ignoreFiles = [`${dockerfilePath}.dockerignore`, contextDir === '.' ? '.dockerignore' : `${contextDir}/.dockerignore`].filter((file) => tracked.has(file));
  const ignoreFile = ignoreFiles[0];
  const cutKey = `${contextDir}\0${ignoreFile ?? ''}`;
  let cut = cuts?.get(cutKey);
  if (cut === undefined) {
    const rules = ignoreFile === undefined ? [] : ignoreRules(fs.readFileSync(path.join(root, ignoreFile), 'utf8'));
    const contextFiles = files.filter((file) => inContext(file) && !isIgnored(rules, relative(file))).sort();
    cut = { contextFiles, left: new Set(contextFiles) };
    cuts?.set(cutKey, cut);
  }
  const { contextFiles, left } = cut;
  const outside = (file: string): boolean => !left.has(file);

  const picked = new Set<string>();
  const vars = new Map<string, string>();
  for (const [key, value] of buildArgs) vars.set(key, value);
  for (const { name, text, line } of instructions) {
    if (name === 'FROM') { continue; }
    if (name === 'ARG' || name === 'ENV') {
      for (const word of words(text)) {
        const eq = word.indexOf('=');
        if (eq < 0) { if (name === 'ARG' && !vars.has(word)) vars.set(word, ''); continue; }
        const key = word.slice(0, eq);
        if (name === 'ENV' || !buildArgs.has(key)) vars.set(key, expand(word.slice(eq + 1), vars));
      }
    } else if (name === 'COPY' || name === 'ADD') {
      const { flags, rest } = flagsOf(words(text));
      if (flags.has('from')) continue;
      const sources = rest.slice(0, -1).map((item) => expand(item, vars));
      const excluded = flags.has('exclude') ? globToRegExp(normal(expand(flags.get('exclude') as string, vars))) : undefined;
      for (const item of sources) {
        if (item.startsWith('<<')) continue;
        if (/^(?:https?:\/\/|git@|ssh:\/\/|git:\/\/)/u.test(item)) throw new ImageInputsError('ARTIFACT_KEY_REMOTE_ADD', `Dockerfile line ${line}: ${name} reads ${item} over the network, which no content key can cover`);
        for (const file of sourceFiles(item, contextDir, contextFiles)) if (excluded === undefined || !excluded.test(relative(file))) picked.add(file);
      }
    } else if (name === 'RUN') {
      // `RUN --mount=type=bind,source=<path>` reads the context (a bind mount without `from` is the context; its default source is the context root).
      for (const mount of text.matchAll(/--mount=(\S+)/gu)) {
        const options = new Map((mount[1] as string).split(',').map((pair) => { const eq = pair.indexOf('='); return eq < 0 ? [pair, ''] as [string, string] : [pair.slice(0, eq), pair.slice(eq + 1)] as [string, string]; }));
        if ((options.get('type') ?? 'bind') !== 'bind' || options.has('from')) continue;
        for (const file of sourceFiles(expand(options.get('source') ?? options.get('src') ?? '.', vars), contextDir, contextFiles)) picked.add(file);
      }
    }
  }
  return { copied: [...picked].sort(), contextFiles, ignoreFile, outside, instructions, syntax };
}

/**
 * What the image of `dockerfile` (repository-relative, forward slashes) is made from, read from the work tree at `root` and the file ids `ids` (every file of the repository by path, check/artifact-key.mts `blobIds`).
 * `context` is the build context folder (default the repository root); `buildArgs` the build arguments the image is built with.
 */
export function imageInputs({ root, dockerfile, context = '.', ids, buildArgs = new Map() }: { root: string; dockerfile: string; context?: string; ids: ReadonlyMap<string, string>; buildArgs?: ReadonlyMap<string, string> }): ImageInputs {
  const contextDir = normal(context).replace(/\/+$/u, '') || '.';
  const dockerfilePath = normal(dockerfile);
  const { copied, ignoreFile, instructions, syntax } = contextReads({ root, dockerfile, context, files: [...ids.keys()], buildArgs });
  const files: Record<string, string> = {};
  const add = (file: string): void => { const id = ids.get(file); if (id !== undefined) files[file] = id; };
  add(dockerfilePath);
  if (ignoreFile !== undefined) add(ignoreFile);
  for (const file of copied) add(file);
  // A lockfile is an input only when the build reads it (a COPY, an ADD or a bind mount names it): a context file reaches a build no other way, so an image that
  // installs nothing from the app (a database image, a static server) is not rebuilt by a pin it never reads.
  // The release number of the app root's manifest is no build input: a release raises it and nothing else, so it would rebuild every image of a release
  // that changed only a chart, a value or a document. The root manifest and its npm lockfile are keyed without it (`versionlessId`).
  const rootPrefix = contextDir === '.' ? '' : `${contextDir}/`;
  for (const name of ROOT_MANIFESTS) {
    const file = `${rootPrefix}${name}`;
    if (files[file] === undefined) continue;
    const id = versionlessId(root, file, name !== 'package.json');
    if (id !== undefined) files[file] = id;
  }
  return { files, bases: baseImages(instructions, buildArgs), syntax };
}

/** The app root's manifest and the npm lockfiles that repeat its release number (`version`, and the lockfile's `packages[""].version`). */
const ROOT_MANIFESTS = ['package.json', 'package-lock.json', 'npm-shrinkwrap.json'];

/**
 * The id of a root manifest (or npm lockfile) without its release number: the sha256 of its JSON with the root `version` (and a lockfile's `packages[""].version`)
 * removed, re-serialised in its own key order, so a Windows and a Linux checkout agree and only a change npm reads moves it. Undefined when the file is not a JSON
 * object (the blob id then stands). Why it is safe: `npm ci` resolves the same tree whatever the root's own version says; what an image could still read of it is
 * the number itself (a `/version` route reading package.json), which a deploy names at run time instead (contexts/work/release.md).
 */
export function versionlessId(root: string, file: string, lockfile: boolean): string | undefined {
  let parsed: unknown;
  try { parsed = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8')); } catch { return undefined; }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
  const manifest = { ...(parsed as Record<string, unknown>) };
  delete manifest['version'];
  const packages = manifest['packages'];
  if (lockfile && packages !== null && typeof packages === 'object' && !Array.isArray(packages)) {
    const own = (packages as Record<string, unknown>)[''];
    if (own !== null && typeof own === 'object' && !Array.isArray(own)) {
      const rest = { ...(own as Record<string, unknown>) };
      delete rest['version'];
      manifest['packages'] = { ...(packages as Record<string, unknown>), '': rest };
    }
  }
  return `versionless:${hashText(JSON.stringify(manifest))}`;
}

/** Every file of the folder `dir` (repository-relative; `.` for the whole repository), by path: the inputs of a chart. */
export function folderFiles(dir: string, ids: ReadonlyMap<string, string>): Record<string, string> {
  const folder = normal(dir).replace(/\/+$/u, '');
  const prefix = folder === '.' ? '' : `${folder}/`;
  return Object.fromEntries([...ids].filter(([file]) => file.startsWith(prefix)));
}
