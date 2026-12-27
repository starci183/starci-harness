// format-family.mts - `app check --gate format`: Prettier (HFS_FORMAT) over every tracked file, reused per file. A verdict is made from the file, from Prettier and
// its plugins, and from the options Prettier resolves for that file (`.prettierrc`, its overrides, a shared config, `.editorconfig`) with `.prettierignore`; a
// path whose content hash and whose digest of those (`data.settings`) are unchanged keeps its recorded verdict, every other is formatted again, in batches
// (managed/format.mts). So a raised shared config that resolves to the same options voids nothing. The records are `check/format/`, sparse: a clean file is a
// record with its hash and no finding.
import { judgeDigest } from './judge-digest.mjs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { batches, formatFindings, formattable, loadPrettier, FORMAT, type FormatFinding, type Prettier } from '../managed/format.mjs';
import type { HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { reconcile } from './jsonl.mjs';
import { makeReport } from './report.mjs';
import { canonicalJson } from './jsonl.mjs';
import { hashFile, hashText } from './hash.mjs';
import { installOf, lockClosureOf, readsContext } from './package-closure.mjs';
import { byContent, installedContent } from './package-content.mjs';
import type { CacheRecord, CheckSession, FamilyReport, Finding, JsonValue } from './types.mjs';

export const FORMAT_FOLDER = 'check/format';
const STEP = 'prettier';
/** Area files of the format records: app-relative paths, so `fe/apps/web` is the third folder. */
const FORMAT_DEPTH = 3;

export interface FormatFamilyResult {
  readonly findings: FormatFinding[];
  readonly report: FamilyReport;
}

const asFinding = (found: FormatFinding): Finding => ({ path: found.path, line: 0, column: 0, rule: found.code, message: found.message });
const fromFinding = (found: Finding): FormatFinding => ({ code: found.rule, level: 'error', path: found.path, message: found.message });

const IGNORE_FILE = '.prettierignore';
/** The code of this package that decides a file's verdict: this family and the worker it spawns by its path. */
export const FORMAT_JUDGE: readonly URL[] = [new URL('./format-family.mjs', import.meta.url), new URL('../managed/format-worker.mjs', import.meta.url)];
const SETTINGS_AT_ONCE = 256;

/** The content of the prettier the repository resolves, for a tree whose lockfile does not name it. */
function installedPrettier(root: string): string {
  try {
    return installedContent(path.dirname(createRequire(path.join(root, 'package.json')).resolve('prettier/package.json'))) ?? 'not installed';
  } catch {
    return 'not installed';
  }
}

/**
 * For each file of `root`, the digest of what Prettier judges it by besides its text: itself with its dependencies, the ignore file, and the options it resolves for
 * that file with every plugin they name, each by the content of its install and of what that depends on, and the `.editorconfig` files above it (by text:
 * Prettier parses them anew for every file, two milliseconds each, which a run over a whole tree cannot pay). Null where a part of it cannot be traced (a plugin that is
 * a file of the repository, an option that is code): that file is then judged every run.
 */
export function formatSettings(root: string, prettier: Prettier): (file: string) => Promise<string | null> {
  const context = byContent(root, readsContext(root, () => undefined));
  const closures = new Map<string, string | null>();
  /** The installs of a package and of what it depends on, by content; null when the lockfile does not name it. */
  const closureOf = (name: string): string | null => {
    let known = closures.get(name);
    if (known === undefined) {
      const installs = lockClosureOf(root, [name]);
      known = installs.length === 0 ? null : hashText(installs.map((install) => `${install}\0${context.packageDigest(install)}`).join('\n'));
      closures.set(name, known);
    }
    return known;
  };
  const base = [closureOf('prettier') ?? installedPrettier(root), hashFile(path.join(root, IGNORE_FILE)) ?? 'absent'];
  /** A plugin as the config names it: a package, or a path into one. */
  const plugin = (entry: unknown): string | null => {
    if (typeof entry !== 'string') return null;
    if (path.isAbsolute(entry) || entry.startsWith('.')) {
      const install = installOf(path.relative(root, path.resolve(root, entry)).split(path.sep).join('/'));
      return install === null ? null : closureOf(install.slice(install.lastIndexOf('node_modules/') + 'node_modules/'.length));
    }
    return closureOf(entry.startsWith('@') ? entry.split('/').slice(0, 2).join('/') : (entry.split('/')[0] as string));
  };
  const editorconfigs = new Map<string, string>();
  /** The `.editorconfig` files from the folder of a file up to the root, by content. */
  const editorconfigOf = (folder: string): string => {
    let known = editorconfigs.get(folder);
    if (known === undefined) {
      const own = hashFile(path.join(root, folder, '.editorconfig')) ?? '';
      const above = folder === '.' || folder === '' ? '' : editorconfigOf(path.posix.dirname(folder));
      known = own === '' ? above : hashText(`${folder}\0${own}\0${above}`);
      editorconfigs.set(folder, known);
    }
    return known;
  };
  const hasCode = (value: unknown): boolean => typeof value === 'function' || (typeof value === 'object' && value !== null && Object.values(value).some(hasCode));
  return async (file) => {
    try {
      const options = { ...((await prettier.resolveConfig(path.join(root, file), { editorconfig: false, useCache: true })) ?? {}) };
      const plugins = options['plugins'] === undefined ? [] : options['plugins'];
      if (!Array.isArray(plugins)) return null;
      delete options['plugins'];
      const named = plugins.map(plugin);
      if (named.some((digest) => digest === null) || hasCode(options)) return null;
      return hashText(canonicalJson({ base, editorconfig: editorconfigOf(path.posix.dirname(file)), options, plugins: named })).slice(0, 24);
    } catch {
      return null;
    }
  };
}

const settingsOfRecord = (record: CacheRecord): JsonValue | undefined => (record.data !== null && typeof record.data === 'object' && !Array.isArray(record.data) ? (record.data as { readonly [key: string]: JsonValue })['settings'] : undefined);

/** Runs the format family against `session`: decides, formats what must be formatted, replaces the records, reports. */
/** What a file's record holds: the code of hfs that judged it and what its Prettier settings resolve to. */
export const judgedSettings = (code: string, settings: string): string => hashText(`${code}\0${settings}`).slice(0, 24);

export async function runFormatFamily(session: CheckSession, { files, prettier, execute, judge }: { files: readonly string[]; prettier?: Prettier | undefined; execute?: HeavyNodeRun | undefined; judge?: (() => string | null) | undefined }): Promise<FormatFamilyResult> {
  const decision = session.decide('format');
  const candidates = formattable(files).filter((file) => session.index.hashOf(file) !== undefined);
  const previous = session.records(FORMAT_FOLDER);
  const reusable = decision.mode === 'diff'
    ? new Map(reconcile(previous.filter((record) => record.step === STEP), (file) => session.index.hashOf(file)).map((record) => [record.path, record]))
    : new Map<string, CacheRecord>();
  const resolved = formatSettings(session.root, prettier ?? loadPrettier(session.root));
  // The code of hfs that judges stands in every verdict; a judge nobody can read keeps none.
  const code = judge === undefined ? judgeDigest(session.root, FORMAT_JUDGE) : judge();
  const settingsFor = async (file: string): Promise<string | null> => {
    const own = code === null ? null : await resolved(file);
    return own === null ? null : judgedSettings(String(code), own);
  };
  const settings = new Map<string, string | null>();
  // Side by side: Prettier's search for a config is a row of file system calls for every folder.
  for (const batch of batches(candidates, SETTINGS_AT_ONCE)) await Promise.all(batch.map(async (file) => settings.set(file, await settingsFor(file))));
  for (const [file, record] of reusable) if (settings.get(file) === null || settingsOfRecord(record) !== settings.get(file)) reusable.delete(file);
  const todo = candidates.filter((file) => !reusable.has(file));
  const step = session.progress.step('format', STEP, candidates.length);
  step.tick(candidates.length - todo.length, candidates.length - todo.length, 0);
  const judged = await formatFindings({
    repoRoot: session.root, files: todo, prettier, execute,
    onProgress: (done) => step.tick(candidates.length - todo.length + done, candidates.length - todo.length, done),
  });
  step.end();
  const byPath = new Map<string, FormatFinding[]>();
  for (const found of judged) byPath.set(found.path, [...(byPath.get(found.path) ?? []), found]);
  const records: CacheRecord[] = [];
  for (const file of candidates) {
    const kept = reusable.get(file);
    if (kept !== undefined) records.push(kept);
    else records.push({ path: file, step: STEP, hash: session.index.hashOf(file) ?? '', findings: (byPath.get(file) ?? []).map(asFinding), data: { settings: settings.get(file) ?? null } });
  }
  const findings = records.flatMap((record) => record.findings.map(fromFinding));
  session.replace(FORMAT_FOLDER, records, { depth: FORMAT_DEPTH });
  const untraced = candidates.filter((file) => settings.get(file) === null).length;
  const reason = untraced === 0 ? decision.reason : `${decision.reason} (${String(untraced)} files judged anyway: their Prettier settings cannot be traced)`;
  const report = makeReport({
    family: 'format', mode: decision.mode, reason, checked: todo.length, reused: candidates.length - todo.length,
    previous: previous.flatMap((record) => record.findings), current: records.flatMap((record) => record.findings),
  });
  session.report(report);
  return { findings, report };
}

export { FORMAT };
