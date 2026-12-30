// starci app check --staged: the guard for the tree an app tracks besides source, the app root's .starcistacks. A file of its Work (concepts/, writing/, uat/, or an entry
// that is neither a reserved folder nor an environment) must be product content (the managed .gitignore block admits it, so agent output is refused), and no
// file there may be a plaintext secret (only *.enc is sealed). It is also the secrets guard of the commit: every staged file, in
// any tree, is read from the index and judged with the one secret judgement of `starci app check` (scripts/hfs/rules/secrets.mts: a secret by
// being, an .enc that is no sops envelope, a line that matches a secret pattern), so no plaintext secret reaches the history whatever
// .gitignore says (`git add -f`, a path tracked before a rule tightened). There is no override. It also
// refuses every bypass marker the index holds (`bypass-marker`: an inline disable, a type-check escape, a skipped test, a failure swallowed in a hook or
// workflow; scripts/lib/bypass-markers.mts), so a bypass fails at the commit and not only at the release, and every canvas generator that writes a colour
// (`fe-brand-not-one`, scripts/hfs/rules/brand-one.mts). Its data guard (`data-in-code`,
// scripts/hfs/rules/data-copies.mts) refuses a copy document in any repository but a copy repository, and in a copy repository
// an unsealed backup file, a sealed standard, a manifest that disagrees with the data files, a file over 4 MiB or a snapshot over 500 MiB (raw/
// included), and in a standard with an adapter/ (`data-adapter-drift`, scripts/hfs/rules/data-adapter.mts) an output the adapter does not write from raw/ or a
// missing guard. At an HFS app root (hfs.json) it also
// refuses a back-end logic file the index adds without its unit spec beside it (BE_UNIT_SPEC_NOT_STAGED,
// scripts/hfs/rules/staged-specs.mts over the coverage scope; a constants-only file has nothing to test), naming the file. The commit hook of a data repository
// (`starci app data standard`) and whoever asks run it; an app has no commit hook, and `starci app check` holds the same rules: secrets, bypass markers, canvas colours and data over the tree,
// agent output and the missing spec over what the branch adds (branchHygieneFindings).
// A merge commit (MERGE_HEAD set) is judged against the merged-in parent: what that branch brought in is its own gates' to judge, and a secret or bypass marker the commit adds against it is refused.
//
// Run inside a full runtime checkout — the repository under judgment is the checkout — it also reports the
// state-root ledger finding of that checkout's scripts/housekeeping/hk-orphan-ledgers.mjs: LEDGER_ORPHAN_STATE_ROOT. Any other repository — a product repo,
// a bare repo — carries no scripts/housekeeping/ledger-hygiene.mjs at its root, so that section is silently absent:
// never a crash, never machine-state findings blamed on a repository that does not own them.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { secretFileFindings } from '../runtime/scripts/hfs/rules/secrets.mjs';
import { stagedSpecFindings } from '../runtime/scripts/hfs/rules/staged-specs.mjs';
import { activeProfile } from '../runtime/scripts/hfs/branch-profile.mjs';
import { RESERVED_STACK_FOLDERS } from '../runtime/scripts/hfs/rules/stacks.mjs';
import { ENVIRONMENT_LEVELS } from '../runtime/scripts/lib/stack-units.mjs';
import { DATA_MANIFEST, copyManifestOf, copyRepositoryDeclared, dataCopyFindings, dataInCodeFindings } from '../runtime/scripts/hfs/rules/data-copies.mjs';
import { ADAPTER_DIR, ADAPTER_OUTPUTS, RAW_DIR, adapterDriftOf, blobId, adapterGuardFindings, isAdapterOutput, isAdapterRepository } from '../runtime/scripts/hfs/rules/data-adapter.mjs';
import { HFS_BYPASS_MARKER, bypassMessage, productBypassHits } from '../runtime/scripts/hfs/rules/bypass-markers.mjs';
import { canvasLiteralFindings, isCanvasGenerator } from '../runtime/scripts/hfs/rules/brand-one.mjs';
import { STACK_ROOT, idleJobs, readGateDeclarations } from '../runtime/scripts/lib/stack-declaration.mjs';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { loadSlotManifest } from '../runtime/scripts/hfs/slots.mjs';
import { ManagedError } from './index.mjs';
import { runGit } from '../runtime/scripts/api/git/lib.mjs';
import { loadTypescript } from '../runtime/scripts/lib/package-at.mjs';

// One git call through the runtime's git owner (scripts/api/git/lib.mts): stdout, or the failure thrown the way execFileSync threw it (error.status carries the exit code). The caller's own env is passed on unchanged: a hook runs with GIT_INDEX_FILE set, which the staged reads must keep seeing.
const git = (cwd: string, args: string[], options: Record<string, unknown> = {}): any => { // reason: runGit's stdout is text, or a Buffer when options.encoding is 'buffer'
  const run = runGit(args, { cwd, env: process.env, ...options });
  if (run.error) throw run.error;
  if (run.status !== 0) throw Object.assign(new Error(`git ${args[0]} exited ${run.status}`), { status: run.status });
  return run.stdout;
};

/** One finding of the hygiene guard: the file, a code and a message. */
export interface HygieneFinding { file: string; code: string; message: string }

const PLAINTEXT_NAME = /(^|\/)(\.env(\..*)?|[^/]*\.(pem|key|identity|age))$/;
/** The app root's stack tree, app-relative (`starci app check --staged` runs at the app root); the product's Work lives in it. */
const STACKS = '.starcistacks/';
/** The committed check cache: written by the CLI, judged by what its files hold (secret-records.mts through the secret judgement), never by a `secrets/` folder in its path. */
const CACHE = '.starcistacks/cache/';
const GUARDED = (file: string): boolean => file.startsWith(STACKS);
/** A path the ignore rules guard as Work: concepts/, writing/, uat/, tech-debt/, a loose file, or a folder that is neither reserved nor an environment (evidence/, logs/, runs/ ...). */
function isWorkPath(file: string): boolean {
  if (!file.startsWith(STACKS)) return false;
  const [, top = '', ...rest] = file.split('/');
  if (rest.length === 0 || top === 'concepts' || top === 'writing' || top === 'uat' || top === 'tech-debt') return true;
  return !RESERVED_STACK_FOLDERS.has(top) && !(ENVIRONMENT_LEVELS as readonly string[]).includes(top);
}

/** The subset of `files` git ignores (as if untracked), asked in one call: a Set of paths. */
function ignoredAmong(cwd: string, files: readonly string[]): Set<string> {
  if (files.length === 0) return new Set();
  try {
    const out = git(cwd, ['check-ignore', '--no-index', '-z', '--stdin'], { input: files.join('\0'), maxBuffer: 64 * 1024 * 1024 });
    return new Set(out.split('\0').filter(Boolean));
  } catch (error) {
    if ((error as { status?: number }).status === 1) return new Set();
    throw error;
  }
}

/** Violations among `files` (repository-relative, '/'-separated): [{ file, code, message }]. `ignored` is a Set of ignored paths. */
export function hygieneFindings(files: readonly string[], ignored: ReadonlySet<string>): HygieneFinding[] {
  const findings: HygieneFinding[] = [];
  for (const file of files) {
    if (ignored.has(file) && isWorkPath(file)) {
      findings.push({ file, code: 'HFS_WORK_AGENT_DATA', message: 'is agent output, which the .gitignore block of .starcistacks refuses; keep it in the scratchpad or the blob store' });
    }
    if (file.startsWith(STACKS) && !file.startsWith(CACHE) && !/\.enc(?:\.yaml)?$/.test(file) && !file.endsWith('.env.example') && !file.endsWith('/secrets/.gitkeep')) {
      if (file.includes('/secrets/')) findings.push({ file, code: 'HFS_PLAINTEXT_SECRET', message: 'sits under secrets/ but is not sealed; only <slug>.enc may be tracked' });
      else if (PLAINTEXT_NAME.test(file)) findings.push({ file, code: 'HFS_PLAINTEXT_SECRET', message: 'is a plaintext secret; seal it to .starcistacks/<env>/<stack>/secrets/<slug>.enc' });
    }
  }
  return findings;
}

const gitList = (cwd: string, args: string[]): string[] => (git(cwd, args, { maxBuffer: 64 * 1024 * 1024 }) as string).split('\0').filter(Boolean);

/**
 * The merged-in parent of a merge commit in progress (the commit MERGE_HEAD names), or null when no merge is being concluded. A merge brings in
 * the content of the branch it merges, and that content is judged by that branch's own gates; the staged guard of the merge judges what the
 * commit changes against that parent (a conflict resolution that adds a secret or a bypass marker is such a change).
 */
export const mergeParentOf = (cwd: string): string | null => {
  try {
    return String(git(cwd, ['rev-parse', '-q', '--verify', 'MERGE_HEAD'])).trim() || null;
  } catch {
    return null;
  }
};

/** Files staged for the next commit (added, copied, modified, renamed); in a merge, only those whose staged content differs from `parent`, the merged-in commit. */
export const stagedFiles = (cwd: string, parent: string | null = null): string[] => gitList(cwd, ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z', ...(parent === null ? [] : [parent, '--'])]);

/** Every tracked file. */
export const trackedFiles = (cwd: string): string[] => gitList(cwd, ['ls-files', '-z']);

/** Files the index adds for the next commit (in a merge, the files it adds to `parent`, the merged-in commit). */
const addedFiles = (cwd: string, parent: string | null = null): string[] => gitList(cwd, ['diff', '--cached', '--name-only', '--diff-filter=A', '-z', ...(parent === null ? [] : [parent, '--'])]);

/**
 * What `starci app check` judges of the files a branch brings (`changed` since `base`, gallery-coupling.mts changedSince), read from the disk: agent output or a plaintext
 * secret forced into `.starcistacks/`, and a new back-end logic file without its unit spec. Each is asked of what the branch adds, so a file the base holds is never its finding.
 */
export function branchHygieneFindings(cwd: string, changed: readonly string[], base: string | null): HygieneFinding[] {
  // The files of the base in one call: a branch may have changed thousands.
  const held = new Set(base === null || changed.length === 0 ? [] : gitList(cwd, ['ls-tree', '-r', '-z', '--name-only', '--full-tree', base]));
  const added = changed.filter((file) => !held.has(file) && fs.existsSync(path.join(cwd, file)));
  const guarded = added.filter(GUARDED);
  const onDisk = (file: string): string | null => { try { return fs.readFileSync(path.join(cwd, file), 'utf8'); } catch { return null; } };
  const specs = activeProfile(cwd).declaredOff.test === undefined ? missingSpecFindings(cwd, { added, indexed: new Set([...trackedFiles(cwd), ...changed]), textOf: onDisk }) : [];
  return [...hygieneFindings(guarded, ignoredAmong(cwd, guarded.filter(isWorkPath))), ...specs];
}

/** The new back-end logic files staged without their unit spec, at an HFS app root only (a repository without hfs.json has no slots). */
function missingSpecFindings(cwd: string, { added = addedFiles(cwd), indexed, manifest, textOf }: { added?: string[]; indexed?: Set<string>; manifest?: unknown; textOf?: (file: string) => string | null } = {}): HygieneFinding[] {
  if (!fs.existsSync(path.join(cwd, 'hfs.json')) || !added.some(file => file.startsWith('be/'))) return [];
  const staged = (file: string): string | null => {
    try { return git(cwd, ['show', `:${file}`]); } catch { return null; }
  };
  let ts: ReturnType<typeof loadTypescript> = null;
  try { ts = loadTypescript(cwd, import.meta.dirname); } catch { ts = null; }
  return stagedSpecFindings(manifest ?? loadSlotManifest(), added, indexed ?? new Set(trackedFiles(cwd)), { ts, staged: textOf ?? staged });
}

const MAX_STAGED_BYTES = 1024 * 1024;

/** A record file of a data repository (`data-in-code`) is read up to this size: a sealed record file outgrows the secret guard's 1 MB. */
const MAX_DATA_BYTES = 64 * 1024 * 1024;

/** The text of `file` as the index holds it (what the commit would record), or as the commit `rev` holds it, or null when it is absent, binary or over `max` bytes (1 MB). */
function stagedText(cwd: string, file: string, max = MAX_STAGED_BYTES, rev = ''): string | null {
  try {
    const blob = git(cwd, ['show', `${rev}:${file}`], { encoding: 'buffer', maxBuffer: max * 2 });
    return blob.length > max || blob.includes(0) ? null : blob.toString('utf8');
  } catch {
    return null;
  }
}

/** Whether the commit `rev` holds `file` (a file the merged-in parent lacks has no findings of its own there, whatever its name says). */
const existsAt = (cwd: string, file: string, rev: string): boolean => {
  try { git(cwd, ['cat-file', '-e', `${rev}:${file}`]); return true; } catch { return false; }
};

/** A finding with its line number taken out: the same hit keeps its key when the merge moves it to another line. */
const hitKey = (finding: HygieneFinding): string => `${finding.code} ${finding.message.startsWith(`${finding.file}:`) ? finding.message.slice(finding.file.length + 1).replace(/^\d+/, '') : finding.message}`;

/** The findings of `found` that the merged-in parent does not already carry in the same file: what the merge itself adds. */
const newAgainst = (found: HygieneFinding[], inParent: () => HygieneFinding[], parent: string | null): HygieneFinding[] => {
  if (parent === null || found.length === 0) return found;
  const known = new Set(inParent().map(hitKey));
  return found.filter((finding) => !known.has(hitKey(finding)));
};

/**
 * The per-file rules of `app check` (check.mts perFileRules: a file's findings depend on that file alone) and the judgement of the staged guard that runs each
 * over the staged files: every static rule that can be scoped to one file runs at the commit too (contexts/lane/check/levels.yaml), and
 * `check-one-level.spec.mts` asserts that every member of perFileRules is listed here.
 */
export const STAGED_FILE_RULES: Readonly<Record<string, string>> = Object.freeze({
  secret: 'secretGuardFindings: the one secret judgement (rules/secrets.mts) over each staged file read from the index',
  'bypass-marker': 'bypassGuardFindings: the bypass markers (`bypass-marker`) of each staged file read from the index',
  'canvas-literal': 'canvasGuardFindings: the colour a staged canvas generator writes (`fe-brand-not-one`), read from the index',
});

/** The secret findings of `files` read from the index (in a merge, only those the merged-in `parent` does not carry already), as {file, code, message}; a file the name check already refused is not reported twice. */
function secretGuardFindings(cwd: string, files: readonly string[], alreadyRefused: ReadonlySet<string> = new Set(), parent: string | null = null): HygieneFinding[] {
  const at = (file: string, rev: string): HygieneFinding[] => {
    const manifestText = /(?:^|\/)README\.md$/.test(file) ? stagedText(cwd, path.posix.join(path.posix.dirname(file), '.starcistacks/application-stacks.yaml'), MAX_STAGED_BYTES, rev) ?? undefined : undefined;
    return secretFileFindings({ file, text: stagedText(cwd, file, MAX_STAGED_BYTES, rev), manifestText }).map((finding: { code: string; message: string }) => ({ file, code: finding.code, message: finding.message }));
  };
  return files.filter(file => !alreadyRefused.has(file)).flatMap((file) => newAgainst(at(file, ''), () => parent !== null && existsAt(cwd, file, parent) ? at(file, parent) : [], parent));
}

/** The bypass markers (`bypass-marker`) of `files` read from the index (in a merge, only those the merged-in `parent` does not carry already): an inline disable, a type-check escape, a skipped test or a swallowed failure fails at the commit. */
function bypassGuardFindings(cwd: string, files: readonly string[], parent: string | null = null): HygieneFinding[] {
  // The jobs of the managed ci.yml the staged gate declaration idles are its render (contexts/lane/lint/gate-off-shown.yaml), not a bypass; the commit records that declaration.
  const declared = stagedText(cwd, `${STACK_ROOT}/application-stacks.yaml`);
  let doc: unknown = null;
  try { doc = declared === null ? null : parseYaml(declared); } catch { doc = null; }
  const idle = idleJobs(readGateDeclarations(doc).off);
  const at = (file: string, rev: string): HygieneFinding[] => {
    const text = stagedText(cwd, file, MAX_STAGED_BYTES, rev);
    return text === null ? [] : productBypassHits(file, text, idle).map((hit: unknown) => ({ file, code: HFS_BYPASS_MARKER, message: bypassMessage(file, hit) }));
  };
  return files.flatMap((file) => newAgainst(at(file, ''), () => parent !== null && existsAt(cwd, file, parent) ? at(file, parent) : [], parent));
}

/** The colour literals (`fe-brand-not-one`) of the canvas generators among `files`, read from the index (in a merge, only those the merged-in `parent` does not carry already). */
function canvasGuardFindings(cwd: string, files: readonly string[], parent: string | null = null): HygieneFinding[] {
  const at = (file: string, rev: string): HygieneFinding[] => canvasLiteralFindings(file, stagedText(cwd, file, MAX_STAGED_BYTES, rev) ?? '').map((finding) => ({ file, code: finding.code, message: finding.message }));
  return files.filter(isCanvasGenerator).flatMap((file) => newAgainst(at(file, ''), () => parent !== null && existsAt(cwd, file, parent) ? at(file, parent) : [], parent));
}

/** A staged or just deleted declaration still requires the app guard when hfs.json is gone from disk. */
export const indexedApp = (cwd: string): boolean => gitList(cwd, ['ls-files', '-z', '--', 'hfs.json']).length > 0
  || gitList(cwd, ['diff', '--cached', '--name-only', '--no-renames', '-z', '--', 'hfs.json']).length > 0;

/** One immutable index inventory for the managed guard. The renderer asks only for the files it needs. */
export interface ManagedIndex {
  readonly files: ReadonlySet<string>;
  has(file: string): boolean;
  get(file: string): string | undefined;
  list(dir: string): { name: string; isDirectory(): boolean }[];
  current(): boolean;
}

export function managedIndex(cwd: string): ManagedIndex {
  const list = (): string => git(cwd, ['ls-files', '--stage', '-z'], { maxBuffer: MAX_DATA_BYTES });
  const before = list();
  const blobs = new Map<string, string>();
  const folders = new Map<string, Set<string>>();
  for (const line of before.split('\0').filter(Boolean)) {
    const tab = line.indexOf('\t');
    const file = line.slice(tab + 1);
    const [mode, oid, stage] = line.slice(0, tab).split(' ');
    if (!oid || stage !== '0') throw new ManagedError('HFS_MANAGED_FILE_DRIFT', `${file} is unresolved in the index`);
    blobs.set(file, mode === '100644' || mode === '100755' ? oid : '');
    let dir = '';
    for (const part of file.split('/')) {
      if (!folders.has(dir)) folders.set(dir, new Set());
      folders.get(dir)?.add(part);
      dir = dir ? dir + '/' + part : part;
    }
  }
  const read = new Map<string, string>();
  const has = (file: string): boolean => {
    if (blobs.get(file) === '') throw new ManagedError('HFS_MANAGED_FILE_DRIFT', `${file} is not a regular file in the index`);
    return blobs.has(file);
  };
  const get = (file: string): string | undefined => {
    if (!has(file)) return undefined;
    const oid = blobs.get(file) as string;
    if (!read.has(file)) {
      // The same proof as the data adapter. A different or absent working file always reads the immutable blob.
      const full = path.join(cwd, file);
      const disk = fs.lstatSync(full, { throwIfNoEntry: false })?.isFile() ? fs.readFileSync(full) : undefined;
      const body: string = disk && blobId(disk) === oid ? disk.toString('utf8') : git(cwd, ['cat-file', 'blob', oid], { maxBuffer: MAX_DATA_BYTES });
      read.set(file, body);
    }
    return read.get(file);
  };
  return {
    files: new Set(blobs.keys()), get, has,
    list: dir => [...(folders.get(dir) ?? [])].map(name => ({ name, isDirectory: () => folders.has(dir ? dir + '/' + name : name) })),
    current: () => before === list(),
  };
}

const parseJson = (text: string | null): unknown => {
  try { return text === null ? null : JSON.parse(text); } catch { return null; }
};

/**
 * `data-adapter-drift` over the index of an adapter repository (scripts/hfs/rules/data-adapter.mts): raw/ as the index holds it is checked out into a scratch
 * folder, the adapter of the working tree (adapter/ with its node_modules) runs over it twice, and what it writes is compared by blob id with the
 * index's manifest.json, data/, blobs/ and index/. An adapter/ the index does not hold as it stands is refused first: the check would judge
 * code the commit does not record.
 */
function adapterIndexDrift(cwd: string, tracked: readonly string[]): Array<{ code: string; path?: unknown; message: string }> {
  try { git(cwd, ['diff', '--quiet', '--', ADAPTER_DIR]); } catch {
    return [{ code: 'HFS_DATA_ADAPTER_DRIFT', path: ADAPTER_DIR, message: `${ADAPTER_DIR} has changes the index does not hold: stage them (or set them aside) so the adapter that runs is the one the commit records (\`data-adapter-drift\`)` }];
  }
  const committed = new Map<string, string>();
  for (const line of (git(cwd, ['ls-files', '-s', '-z', '--', ...ADAPTER_OUTPUTS.map((output) => output.replace(/\/$/u, ''))], { maxBuffer: 64 * 1024 * 1024 }) as string).split('\0').filter(Boolean)) {
    const match = /^\d+ ([0-9a-f]+) \d\t(.+)$/u.exec(line);
    if (match !== null && isAdapterOutput(String(match[2]))) committed.set(String(match[2]), String(match[1]));
  }
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-adapter-'));
  try {
    const raw = tracked.filter((file) => file.startsWith(RAW_DIR));
    if (raw.length > 0) git(cwd, ['checkout-index', `--prefix=${scratch.split(path.sep).join('/')}/index/`, '-z', '--stdin'], { input: raw.join('\0') });
    fs.mkdirSync(path.join(scratch, 'index', 'raw'), { recursive: true });
    return adapterDriftOf({ root: cwd, rawDir: path.join(scratch, 'index', 'raw'), committed, scratch });
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * The data guard (`data-in-code`, scripts/hfs/rules/data-copies.mts) over `files` as the index holds them. In a copy repository (a root
 * manifest.json of schema starci/data-manifest, no hfs.json) every commit has the whole index judged: sealing by purpose, the manifest
 * against the data files, the size of a file and of the snapshot. In any other repository a staged copy document (a data manifest, a
 * sops binary-mode envelope) is refused: data lives in git only in a copy repository.
 */
function dataGuardFindings(cwd: string, files: readonly string[]): HygieneFinding[] {
  const read = (file: string): string | null => stagedText(cwd, file, MAX_DATA_BYTES);
  const manifestText = read(DATA_MANIFEST);
  const asHygiene = (finding: { code: string; path?: unknown; message: string }): HygieneFinding => ({ file: String(finding.path), code: finding.code, message: finding.message });
  if (copyRepositoryDeclared(manifestText, stagedText(cwd, 'hfs.json')) !== null) {
    const sizeOf = (file: string): number | null => {
      try { return Number.parseInt(String(git(cwd, ['cat-file', '-s', `:${file}`])).trim(), 10); } catch { return null; }
    };
    const tracked = trackedFiles(cwd);
    const copy = dataCopyFindings({ manifestText, files: tracked, read, sizeOf });
    const standard = copyManifestOf(parseJson(manifestText))?.purpose === 'seed-standard' && isAdapterRepository(tracked);
    return (standard ? [...copy, ...adapterGuardFindings({ files: tracked, read }), ...adapterIndexDrift(cwd, tracked)] : copy).map(asHygiene);
  }
  return files.filter((file) => file.endsWith('.json')).flatMap((file) => dataInCodeFindings(file, read(file)).map(asHygiene));
}

/**
 * Findings for `files`: the guarded trees, then the secret guard, the bypass guard, the canvas guard and the data guard over every file. `parent` is the merged-in
 * commit of a merge in progress: a secret, bypass marker or canvas colour the parent's own version of the file already carries is not the merge's finding (the
 * merged-in branch's gates own it), so only what the commit adds against it is judged.
 */
export function judge(cwd: string, files: readonly string[], parent: string | null = null): { checked: number; findings: HygieneFinding[] } {
  const guarded = files.filter(GUARDED);
  const findings = hygieneFindings(guarded, ignoredAmong(cwd, guarded.filter(isWorkPath)));
  const refused = new Set(findings.filter(finding => finding.code === 'HFS_PLAINTEXT_SECRET').map(finding => finding.file));
  return { checked: files.length, findings: [...findings, ...secretGuardFindings(cwd, files, refused, parent), ...bypassGuardFindings(cwd, files, parent), ...canvasGuardFindings(cwd, files, parent), ...dataGuardFindings(cwd, files)] };
}

// The scripts/housekeeping/ledger-hygiene.mjs of the checkout under judgment: the root git names for `cwd`, which carries
// that script only when the repository IS a full StarCi runtime checkout (packages/hfs/managed/ sits 3 directories
// under such a root). A product repository — or a
// bare repo — has no such file, so the section is silently absent wherever this module happens to be installed.
const ledgerHygieneScript = (cwd: string): string | null => {
  try {
    const root = git(cwd, ['rev-parse', '--show-toplevel']).trim();
    return path.join(root, 'scripts', 'housekeeping', 'ledger-hygiene.mjs');
  } catch {
    return null;
  }
};

/**
 * The state-root ledger findings (LEDGER_ORPHAN_STATE_ROOT) of the checkout containing
 * `cwd`, as {code, file, message} entries; [] when that checkout carries no ledger-hygiene script. Never throws: a
 * report failure is one HFS_LEDGER_HYGIENE_UNAVAILABLE finding, not a crash of `starci app check --staged`.
 */
async function ledgerHygieneFindings(cwd = process.cwd()): Promise<HygieneFinding[]> {
  const script = ledgerHygieneScript(cwd);
  if (!script || !fs.existsSync(script)) return [];
  try {
    const { ledgerHygieneReport } = await import(pathToFileURL(script).href);
    const report = await ledgerHygieneReport({ apply: false });
    return [
      ...report.orphans.map((o: { code: string; ledgerId: string; name?: string; reason: string; sourceRoots: string[] }) => ({ code: o.code, file: o.ledgerId, message: `ledger ${o.name ?? o.ledgerId} - ${o.reason}; source roots: ${o.sourceRoots.join(', ') || '(none)'}` })),
    ];
  } catch (error) {
    return [{ code: 'HFS_LEDGER_HYGIENE_UNAVAILABLE', file: script, message: `could not run: ${String((error as Error | undefined)?.message ?? error).slice(0, 200)}` }];
  }
}

/** `starci app check --staged`: checks staged files (for the staged run also the new logic files without a spec) plus state-root ledger findings when reachable; returns the exit code. */
export async function runWorkHygiene({ cwd = process.cwd(), out = (line: string): unknown => process.stdout.write(`${line}\n`), files }: { cwd?: string; out?: (line: string) => unknown; files?: string[] } = {}): Promise<number> {
  // A merge commit judges what it changes against the merged-in parent (MERGE_HEAD), never the content that branch brought in.
  const parent = files ? null : mergeParentOf(cwd);
  const judged = judge(cwd, files ?? stagedFiles(cwd, parent), parent);
  const { checked } = judged;
  // The unit-spec guard is the test gate's: an app that declares tests off (contexts/lane/lint/gate-off.yaml) asks for no spec beside a new logic file, and says so.
  const testOff = activeProfile(cwd).declaredOff.test;
  if (!files && testOff !== undefined) out(`test: off (declared: ${testOff}); the unit-spec guard is not run`);
  const findings = [...judged.findings, ...(files || testOff !== undefined ? [] : missingSpecFindings(cwd, { added: addedFiles(cwd, parent) }))];
  const ledgerFindings = await ledgerHygieneFindings(cwd);
  const all = [...findings, ...ledgerFindings];
  for (const finding of all) out(`${finding.code} ${finding.file} ${finding.message}`);
  out(`starci app check --staged: ${checked} staged file(s) checked, ${findings.length} finding(s), ${ledgerFindings.length} ledger finding(s)`);
  return all.length ? 1 : 0;
}
