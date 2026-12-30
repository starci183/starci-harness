// data-copies.mts - `data-in-code`: data lives in seed copies, never in code (contexts/project/data/seed-copies.yaml). One judgement, two gates:
//   - the hfs check of `starci app check`, at the root of an app (a code project): dataBoundaryFindings over the tracked tree;
//   - the commit hook's hygiene guard (`starci app check --staged`, managed/hygiene.mts) over any repository: a COPY REPOSITORY is judged by
//     dataCopyFindings, any other repository by dataInCodeFindings.
// A copy repository is a repository whose root holds no hfs.json and whose root manifest.json carries `schema: "starci/data-manifest"`:
// the manifest the driver wrote is the declaration, so no second file states it. A code project (hfs.json) is never one, whatever it tracks.
//   in a code project:
//   HFS_DATA_IN_CODE        a tracked copy manifest, a tracked file of the data/ blobs/ index/ tree next to one, or a sops binary-mode
//                           envelope (`*.sops.json` with a `data` member): copy documents live in the copy repository only; or package.json
//                           (dependencies of every kind, workspaces), .gitmodules, tsconfig/jsconfig naming a repository that
//                           ends -seed-standard or -seed-backup-<env>;
//   in a copy repository:
//   HFS_DATA_COPY_INVALID   a seed-backup's file under data/ blobs/ index/ is no `*.sops.json` sops envelope; a seed-standard holds a sops
//                           envelope or an `*.sops.json` / `*.enc.yaml` file, or its manifest says sealing; the manifest's `files` keys and the
//                           tracked data files disagree (sealed names carry `.sops.json` when the sealing is sops-age), or its purpose and its
//                           format name (`<name>-seed-standard`, `<name>-seed-backup-<env>`) disagree; a data file, or a file of raw/
//                           (what people author in a standard with an adapter, `data-adapter-drift`), over 4 MiB; the data files and raw/ together over
//                           500 MiB: the data set has outgrown git and needs the s3 driver.
// raw/ is judged like the data files for sealing (a standard holds no sealed file anywhere), for size and for the manifest, whose files index
// names data files only; data-adapter.mts (`data-adapter-drift`) judges that the outputs are the adapter's.
// Findings name files, fields and counts, never a value; keys of a document are read, no value beyond them.
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject as plain } from '../../../engine/plain-object.mjs';
import { isSopsEnvelope } from '../../lib/sops-envelope.mjs';
import { found } from './read.mjs';
import type { Finding, Parsed, Repo } from './rule-types.mjs';

// The limits below are owned by `@starci/seed` src/words.ts (GIT_CAP_BYTES, GIT_SHARD_BYTES); @starci/hfs does not depend on
// @starci/seed, so the numbers are copied, and a spec pins them to the law (4 MiB per file, 500 MiB per snapshot).
/** The whole snapshot one git copy may hold: 500 MiB. */
export const GIT_CAP_BYTES = 524_288_000;
/** The largest data file of a git copy: 4 MiB. */
export const GIT_SHARD_BYTES = 4_194_304;

/** The schema of a copy repository's root manifest. */
export const DATA_MANIFEST_SCHEMA = 'starci/data-manifest';
/** The manifest at a copy repository's root. */
export const DATA_MANIFEST = 'manifest.json';
/** The folder a seed-standard keeps its authored material in, beside an adapter/ (`data-adapter-drift`): sized and capped like the data files, never listed by the manifest. */
export const RAW_TREE = 'raw/';
/** The trees of a copy repository that hold data files. */
export const DATA_TREES = ['data/', 'blobs/', 'index/'] as const;
/** The suffix of a sealed data file (sops binary mode). */
export const SEALED_SUFFIX = '.sops.json';
/** A copy repository's format: `<name>-seed-standard` (group 1 set) or `<name>-seed-backup-<env>` (group 2 the environment). */
const FORMAT = /^[a-z0-9][a-z0-9-]*?(?:-seed-(standard)|-seed-backup-([a-z0-9][a-z0-9-]*))$/u;
/** A repository named by a dependency: ends -seed-standard or -seed-backup-<env> as a whole name. */
const COPY_NAME = /(?<![A-Za-z0-9._-])[A-Za-z0-9][A-Za-z0-9._-]*-seed-(?:standard|backup-[a-z0-9][a-z0-9-]*)(?![A-Za-z0-9_-])/u;
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies', 'bundledDependencies', 'workspaces'];
/** A tracked JSON is read whole up to this size for the manifest judgement. */
const MAX_JSON_BYTES = 8 * 1024 * 1024;

const parse = (text: string | null): Parsed => {
  if (text === null) return undefined;
  try { return JSON.parse(text.replace(/^\uFEFF/u, '')); } catch { return undefined; }
};

/** The manifest object when `doc` is a copy manifest (schema starci/data-manifest), else null. */
export const copyManifestOf = (doc: Parsed): Record<string, Parsed> | null => (plain(doc) && doc.schema === DATA_MANIFEST_SCHEMA ? doc as Record<string, Parsed> : null);

/** The purpose a format name states (`seed-standard`, `seed-backup`) and the environment of a backup's name; null when it is neither. */
export function formatPurpose(format: unknown): { purpose: 'seed-standard' | 'seed-backup'; environment: string | null } | null {
  const match = typeof format === 'string' ? FORMAT.exec(format) : null;
  if (match === null) return null;
  return match[1] ? { purpose: 'seed-standard', environment: null } : { purpose: 'seed-backup', environment: match[2] as string };
}

/** The manifest a copy repository's root declares, from the texts of its root manifest.json and hfs.json (null: absent); null when it is no copy repository. */
export const copyRepositoryDeclared = (manifestText: string | null, hfsText: string | null): Record<string, Parsed> | null => (hfsText === null ? copyManifestOf(parse(manifestText)) : null);

const isDataFile = (file: string): boolean => DATA_TREES.some((tree) => file.startsWith(tree));
/** A file the size limits count: a data file, or a file of raw/. */
const isSizedFile = (file: string): boolean => isDataFile(file) || file.startsWith(RAW_TREE);

/** What a parsed document of a copy is when it is tracked in a code project: a manifest, or a sops binary-mode envelope (`data` member); null for any other document. */
function copyDocumentKind(file: string, doc: Parsed, text: string): string | null {
  if (copyManifestOf(doc) !== null) return 'data manifest';
  if (file.endsWith(SEALED_SUFFIX) && plain(doc) && Object.hasOwn(doc, 'data') && Object.hasOwn(doc, 'sops') && isSopsEnvelope(text)) return 'sealed copy file';
  return null;
}

/** HFS_DATA_IN_CODE for one file of a code project, from its text (null: unreadable, judged as nothing). */
export function dataInCodeFindings(file: string, text: string | null): Finding[] {
  if (!file.endsWith('.json') || text === null) return [];
  const kind = copyDocumentKind(file, parse(text), text);
  return kind === null ? [] : [found('HFS_DATA_IN_CODE', file, `${file} is a ${kind} of a seed copy; data lives in git only in a copy repository (<name>-seed-standard, <name>-seed-backup-<env>): move it there and remove it from this project (contexts/project/data/code-and-copies.yaml)`, { kind })];
}

/** HFS_DATA_IN_CODE for the data/ blobs/ index/ trees next to a tracked manifest: `manifests` are the tracked manifest paths, `all` the tracked tree. One finding per tree. */
export function dataTreeInCodeFindings(manifests: readonly string[], all: readonly string[]): Finding[] {
  const findings: Finding[] = [];
  for (const manifest of manifests) {
    const base = path.posix.dirname(manifest) === '.' ? '' : `${path.posix.dirname(manifest)}/`;
    for (const tree of DATA_TREES) {
      const held = all.filter((file) => file.startsWith(`${base}${tree}`));
      if (held.length) findings.push(found('HFS_DATA_IN_CODE', `${base}${tree}`, `${base}${tree} holds ${String(held.length)} copy file(s) next to the data manifest ${manifest}; data lives in git only in a copy repository: move the tree there and remove it from this project (contexts/project/data/code-and-copies.yaml)`, { kind: 'copy tree', files: held.length }));
    }
  }
  return findings;
}

/** True for the files through which a code project could depend on another repository: package.json, .gitmodules, tsconfig/jsconfig. */
export const isDependencyFile = (file: string): boolean => /(?:^|\/)(?:package\.json|\.gitmodules|[tj]sconfig(?:\.[^/]*)?\.json)$/u.test(file);

/** HFS_DATA_IN_CODE for one dependency file of a code project. */
export function dataDependencyFindings(file: string, text: string | null): Finding[] {
  if (text === null || !isDependencyFile(file) || !text.includes('-seed-')) return [];
  const at = (where: string, repository: string) => [found('HFS_DATA_IN_CODE', file, `${file} names the copy repository ${repository} in ${where}; a code project never depends on a seed copy (no dependency, submodule, workspace or path into one): its data enters through the bring-up's seed step or an explicit sync (contexts/project/data/code-and-copies.yaml)`, { repository })];
  if (!file.endsWith('package.json')) {
    const name = COPY_NAME.exec(text)?.[0];
    return name === undefined ? [] : at(file.endsWith('.gitmodules') ? 'a submodule' : 'a path', name);
  }
  const doc = parse(text);
  if (!plain(doc)) return [];
  for (const field of DEPENDENCY_FIELDS) {
    const name = doc[field] === undefined ? undefined : COPY_NAME.exec(JSON.stringify(doc[field]))?.[0];
    if (name !== undefined) return at(field, name);
  }
  return [];
}

/** The text of a tracked JSON or .gitmodules file, whole up to 8 MiB; null when it is absent or larger. */
function jsonTextOf(repoRoot: string, file: string): string | null {
  try {
    const target = path.join(repoRoot, file);
    return fs.statSync(target).size > MAX_JSON_BYTES ? null : fs.readFileSync(target, 'utf8');
  } catch {
    return null;
  }
}

/** Findings of `data-in-code` at the app root of an app (a code project): copy documents and trees, dependencies on a copy repository. */
export function dataBoundaryFindings({ repoRoot, repo, isRoot, all = [] }: { repoRoot: string; repo: Repo; isRoot: boolean; all?: string[] }): Finding[] {
  if (repo?.kind !== 'app' || isRoot === false) return [];
  const findings: Finding[] = [];
  const manifests: string[] = [];
  for (const file of all) {
    if (!file.endsWith('.json') && !file.endsWith('.gitmodules')) continue;
    const text = jsonTextOf(repoRoot, file);
    if (file.endsWith('.json') && copyManifestOf(parse(text)) !== null) manifests.push(file);
    findings.push(...dataInCodeFindings(file, text), ...dataDependencyFindings(file, text));
  }
  return [...findings, ...dataTreeInCodeFindings(manifests, all)];
}

/** The reads a copy repository's judgement makes: the tracked paths, a file's text (null: absent, binary or too large) and its byte size (null: unknown). */
export interface CopyReader { files: readonly string[]; read: (file: string) => string | null; sizeOf: (file: string) => number | null }

const drift = (message: string, file = DATA_MANIFEST): Finding => found('HFS_DATA_COPY_INVALID', file, `${message} (contexts/project/data/copy-format.yaml)`);

/** A snapshot's set headers use the format of the copy, even when a store uses its own format on the wire. */
function setSchemaFindings(manifest: Record<string, Parsed>): Finding[] {
  if (!Array.isArray(manifest.sets)) return [drift(`${DATA_MANIFEST} sets must be a list`)];
  const findings: Finding[] = [];
  for (const [index, set] of manifest.sets.entries()) {
    if (!plain(set) || typeof set.set !== 'string' || !/^[A-Za-z0-9_$.-]+$/u.test(set.set)
      || (set.form !== 'blob' && set.form !== 'record')
      || set.schema !== (set.form === 'blob' ? 'blob' : `${manifest.format}/${set.set}`)) {
      findings.push(drift(`${DATA_MANIFEST} sets[${index}] needs an unversioned set name and schema blob or <format>/<set> matching its form`));
    }
  }
  return findings;
}

/** A seed adapter must render a standard, even when its repeatable output agrees with the committed bytes. */
export function standardHeaderValid(text: string): boolean {
  const manifest = copyManifestOf(parse(text));
  return manifest !== null && manifest.purpose === 'seed-standard'
    && formatPurpose(manifest.format)?.purpose === 'seed-standard' && setSchemaFindings(manifest).length === 0;
}

/** HFS_DATA_COPY_INVALID: the purpose against the format name and the sealing, the `files` keys against the tracked data files. */
function driftFindings(manifest: Record<string, Parsed>, files: readonly string[]): Finding[] {
  const out = setSchemaFindings(manifest);
  const named = formatPurpose(manifest.format);
  if (named === null) out.push(drift(`${DATA_MANIFEST} format ${JSON.stringify(manifest.format ?? null)} is neither <name>-seed-standard nor <name>-seed-backup-<env>`));
  else if (manifest.purpose !== named.purpose) out.push(drift(`${DATA_MANIFEST} purpose ${JSON.stringify(manifest.purpose ?? null)} disagrees with its format name ${String(manifest.format)}, which states ${named.purpose}`));
  else if (named.environment !== null && plain(manifest.source) && typeof manifest.source.environment === 'string' && manifest.source.environment !== named.environment)
    out.push(drift(`${DATA_MANIFEST} format ${String(manifest.format)} names the environment ${named.environment}, but source.environment is ${manifest.source.environment}`));
  if (manifest.purpose === 'seed-backup' && manifest.sealing !== 'sops-age') out.push(drift(`${DATA_MANIFEST} sealing is ${JSON.stringify(manifest.sealing ?? null)}; a seed-backup is always sops-age`));
  if (!plain(manifest.files)) return [...out, drift(`${DATA_MANIFEST} has no files index (an object keyed by the plain data file name)`)];
  const suffix = manifest.sealing === 'sops-age' ? SEALED_SUFFIX : '';
  for (const key of Object.keys(manifest.files)) if (!isDataFile(key)) out.push(drift(`${DATA_MANIFEST} lists ${key}, which is no data file: its files index names files of data/, blobs/ and index/ only (raw/ is authored material, never an output)`));
  const expected = new Set(Object.keys(manifest.files).filter(isDataFile).map((key) => `${key}${suffix}`));
  const tracked = new Set(files.filter(isDataFile));
  for (const name of expected) if (!tracked.has(name)) out.push(drift(`${DATA_MANIFEST} lists ${name}, which is not tracked`));
  for (const name of tracked) if (!expected.has(name)) out.push(drift(`${name} is tracked but ${DATA_MANIFEST} does not list it`, name));
  return out;
}

/** True for a file that is a sops envelope by name (`*.sops.json`, `*.enc.yaml`). */
const sealedByName = (file: string): boolean => file.endsWith(SEALED_SUFFIX) || file.endsWith('.enc.yaml');
const MAYBE_ENVELOPE = /\.(?:json|ya?ml|env)$/u;

/**
 * Findings of `data-in-code` in a copy repository whose manifest is `manifestText`: sealing by purpose, the manifest
 * against the tracked data files, the size of a file and of the whole snapshot: all HFS_DATA_COPY_INVALID.
 */
export function dataCopyFindings({ manifestText, files, read, sizeOf }: { manifestText: string | null } & CopyReader): Finding[] {
  const manifest = copyManifestOf(parse(manifestText));
  if (manifest === null) return [found('HFS_DATA_COPY_INVALID', DATA_MANIFEST, `${DATA_MANIFEST} is no copy manifest: it carries schema "${DATA_MANIFEST_SCHEMA}" (contexts/project/data/copy-format.yaml)`)];
  const findings = driftFindings(manifest, files);
  const dataFiles = files.filter(isDataFile);
  if (manifest.purpose === 'seed-backup') {
    for (const file of dataFiles) {
      const text = read(file);
      if (!file.endsWith(SEALED_SUFFIX) || text === null || !isSopsEnvelope(text))
        findings.push(found('HFS_DATA_COPY_INVALID', file, `${file} is not sealed: every file under data/, blobs/ and index/ of a seed-backup is a ${SEALED_SUFFIX} sops envelope (binary mode, age) to the environment's recipients; seal it with the driver before the commit (contexts/project/data/copy-format.yaml)`));
    }
  } else if (manifest.purpose === 'seed-standard') {
    if (manifest.sealing !== undefined && manifest.sealing !== 'none') findings.push(found('HFS_DATA_COPY_INVALID', DATA_MANIFEST, `${DATA_MANIFEST} says sealing ${JSON.stringify(manifest.sealing)}; a seed-standard is plain and holds no secret (contexts/project/data/copy-format.yaml)`));
    for (const file of files) {
      if (sealedByName(file) || (MAYBE_ENVELOPE.test(file) && file !== DATA_MANIFEST && isSopsEnvelope(read(file))))
        findings.push(found('HFS_DATA_COPY_INVALID', file, `${file} is sealed; a seed-standard is plain, readable and diffable, and holds no secret: a credential stays in the project's stack custody (contexts/project/data/standard-secrets.yaml)`));
    }
  }
  let total = 0;
  for (const file of files.filter(isSizedFile)) {
    const size = sizeOf(file) ?? 0;
    total += size;
    if (size > GIT_SHARD_BYTES) findings.push(found('HFS_DATA_COPY_INVALID', file, `${file} is ${String(size)} bytes; no data file or raw/ file of a git copy exceeds ${String(GIT_SHARD_BYTES)} bytes (4 MiB): write it in smaller shards or chunks, or split the authored file (contexts/project/data/copy-size.yaml)`, { bytes: size }));
  }
  if (total > GIT_CAP_BYTES) findings.push(found('HFS_DATA_COPY_INVALID', DATA_MANIFEST, `the data files and raw/ of this copy hold ${String(total)} bytes, over the ${String(GIT_CAP_BYTES)} bytes (500 MiB) a git copy may hold: the data set has outgrown git, declare the s3 driver for it (contexts/project/data/copy-size.yaml, contexts/project/data/copy-size.yaml)`, { bytes: total }));
  return findings;
}
