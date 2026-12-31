// lint-family.mts - the `lint` family of the app check cache (contexts/lane/cache/edit-reach.yaml): the per-file results of ESLint
// and stylelint, judged again only for what a change can have altered, on the records of `.starcistacks/cache/lint/<side>/`.
//
// ESLint's own `--cache` is not used. A file's result is reused when the side key is unchanged, or when the file is outside the dirty set:
//   1. the files that changed (hash differs from the record, added, removed) and every file that reaches one through imports, in the new import
//      graph and the recorded one (import-graph.mts); a changed file that declares globals dirties the whole side;
//   2. every file whose project-graph findings (duplicate code, unused exports, tier direction, ...) differ from the recorded ones, taken from the
//      installed canon's own `projectGraph` run once over the side; ESLint itself lints that file again, so ESLint stays the only emitter of a message;
//   3. every file whose declared cross-file inputs (`crossFileInputs` of the canons: siblings, listings, manifests, stylesheets) differ from the
//      digest recorded with its result. A canon without the declaration makes the side a whole-side lint.
// Beside the dirty set stand the files that owe only some rules (rule-digest.mts): each record names the table of rules that judged it, and where a raised canon or
// @starci/hfs moved rules, those rules alone run over the file and replace their own findings. A rule that reads the whole typed program runs again wherever its
// declared `program` input applies as soon as any source of the side moved; one without the declaration, over the whole side.
// The dirty set is linted by the same launcher, chunking and result validation as a full run (the `eslint` and `stylelint` seams); the rest of the
// scope takes its record. Everything the family needs of the world is a seam, so a spec drives it with a fake session and a fake linter.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type TypeScript from 'typescript';
import { braceVariants, globExpression } from '../runtime/scripts/lib/glob.mjs';
import { combineHashes, hashFile, hashText } from './hash.mjs';
import { builtPackagesOf, builtPackagesOfSide } from './built-packages.mjs';
import { AMBIENT, DeclaredPackages } from './declared-packages.mjs';
import { NAME } from './module-names.mjs';
import { installDifferences, installedEntries } from './installed-state.mjs';
import { lockEntries, lockPackageName, packageDigests, type LockEntry } from './fingerprint.mjs';
import { OUTPUTS } from './output-folders.mjs';
import { buildImportGraph, compilerOptionsOf, dirtySetOf, posix, readsOf, type GraphBuild, type GraphHost, type ImportGraph, type ImportNode, type Surface } from './import-graph.mjs';
import { canonicalJson, reconcile, sortFindings } from './jsonl.mjs';
import type { CacheRecord, CheckSession, FamilyReport, Finding, JsonValue } from './types.mjs';

import { owedRules, readTable, stampOf, type RuleTable } from './rule-digest.mjs';

type Ts = typeof TypeScript;

/** Files that are judged by some rules only; `untyped` when none of these rules asks for types or scopes, so the files need no TypeScript program. */
export interface RuleGroup { readonly rules: readonly string[]; readonly files: readonly string[]; readonly untyped: boolean }
/** What one ESLint run of the family asks beside its files. */
export interface EslintAsk { readonly only: readonly RuleGroup[]; /** Whether the run hands out the project graph its rules built. */ readonly graph: boolean }

/** The journal an ESLint run of a side streams to: `file` for one child, `part(i)` the file of the i-th of several parallel chunks (`part(0)` is `file`). */
export interface LintJournal { readonly file: string; part(index: number): string }

/** Record steps of the `lint/<side>` folder. */
export const LINT_STEPS = Object.freeze({ eslint: 'eslint', stylelint: 'stylelint', imports: 'imports', graph: 'graph', meta: 'meta', rules: 'rules' });
/** How many files one ESLint child judges before it appends their results to the journal: a kill loses at most this many (and the batch it was in). */
export const STREAM_BATCH = 250;
/** The record path of the side's own record (no file of the tree holds it). */
export const SIDE_RECORD = '.side';
/** The folder of the rule tables: one record per table, named by its stamp, so two branches that judged under different rules both keep theirs. */
const TABLE_FOLDER = '.rules/';

/** One input a rule reads that the import graph does not carry (`crossFileInputs` of a canon; see its cross-file-inputs.ts). */
export interface CrossFileInput {
  readonly rule: string;
  /** `program`: the rule reads every source of the typed program; it runs again over the files of `appliesTo` that hold one of `mentions` when any source moved. */
  readonly kind: 'content' | 'exists' | 'git' | 'program';
  readonly relativeTo: 'file' | 'side';
  readonly globs: readonly string[];
  readonly appliesTo: readonly string[];
  /** For `git`: the line count above which the rule reads history; a shorter file does not depend on it. */
  readonly minLines?: number;
  /** Side-relative candidates in the current slot view, including absent files. Without a resolver the full globs apply. */
  readonly targets?: (file: string) => readonly string[];
  /** For `program` and `content`: words of which a file holds at least one when the rule can report on it; absent, every file of `appliesTo` counts. */
  readonly mentions?: readonly string[];
  readonly reader?: string;
}
/** One finding of the canon's project graph on a file. */
export interface GraphFinding { readonly rule: string; readonly code: string; readonly line: number; readonly column: number; readonly message: string }
/** What a canon's `projectGraph` export answers. */
export interface GraphSnapshot { readonly files?: number; readonly byFile: Readonly<Record<string, readonly GraphFinding[]>> }

/** What the family needs to know of one installed canon (an ESLint canon, a grammar family, the stylelint canon). */
export interface CanonDeclarations {
  /** The package name, for the reason line. */
  readonly name: string;
  /** Its `crossFileInputs`, or null when the installed canon does not declare them (the side is then linted whole). */
  readonly crossFileInputs: readonly CrossFileInput[] | null;
  /** Whether the canon publishes project-graph rules. */
  readonly graphRules: boolean;
  /** Its `projectGraph` export; null when it publishes graph rules without the export (the side is then linted whole). */
  readonly projectGraph: ((input: { repoRoot: string }) => GraphSnapshot) | null;
  /**
   * The level of each rule the installed canon asks for (its `levels`, else its `recommended`): a replayed finding takes its severity from here, from the canon
   * installed now, never from the run that recorded it (a style rule at warn, contexts/lane/lint/rule-level.yaml). Absent for a canon that publishes no levels: its findings are errors.
   */
  readonly levels?: Readonly<Record<string, 'error' | 'warn'>>;
}

/**
 * The ESLint severity of a replayed finding of `rule`, read from the canons installed now: 1 (warn) for a rule a canon asks at warn, 2 (error) for every other
 * (an unknown rule and a parse error included), so a cached warning is never replayed as an error and a rule raised to error is never replayed as a warning.
 */
export function canonSeverity(canons: readonly CanonDeclarations[]): (rule: string | null) => 1 | 2 {
  const warn = new Set(canons.flatMap((canon) => Object.entries(canon.levels ?? {}).filter(([, level]) => level === 'warn').map(([rule]) => rule)));
  const error = new Set(canons.flatMap((canon) => Object.entries(canon.levels ?? {}).filter(([, level]) => level === 'error').map(([rule]) => rule)));
  return (rule) => (rule !== null && warn.has(rule) && !error.has(rule) ? 1 : 2);
}

/** The fields of an ESLint result the cache keeps and rebuilds. */
export interface EslintMessage { ruleId: string | null; message: string; line?: number; column?: number; endLine?: number; severity?: number; [key: string]: unknown }
export interface EslintResult { filePath: string; messages: EslintMessage[]; /** By rule, the files of the app it was handed code of, relative to the side; `*` for every source. */ foreign?: Readonly<Record<string, readonly string[]>>; [key: string]: unknown }
/** The ESLint result a journaled line stands for, or undefined when the line is not one (a foreign or damaged line): the child's `{ key, messages }` with each message as ESLint gave it. */
function journaledResult(line: unknown, sideRoot: string, relativize: ((message: string) => string) | undefined): EslintResult | undefined {
  if (line === null || typeof line !== 'object') return undefined;
  const { key, messages, foreign } = line as { key?: unknown; messages?: unknown; foreign?: unknown };
  if (typeof key !== 'string' || !Array.isArray(messages) || key === '') return undefined;
  if (!messages.every((message: unknown) => message !== null && typeof message === 'object' && typeof (message as { message?: unknown }).message === 'string')) return undefined;
  const noted = foreign !== null && typeof foreign === 'object' && Object.values(foreign).every((files) => Array.isArray(files) && files.every((file) => typeof file === 'string'));
  return {
    ...(noted ? { foreign: foreign as Record<string, string[]> } : {}),
    filePath: path.join(sideRoot, key),
    messages: (messages as EslintMessage[]).map((message) => ({ ...message, message: relativize === undefined ? message.message : relativize(message.message) })),
  };
}

/** The fields of a stylelint result the cache keeps and rebuilds. */
export interface StylelintWarning { rule: string; text: string; line?: number; column?: number; endLine?: number; severity?: string; [key: string]: unknown }
export interface StylelintResult { source: string; warnings: StylelintWarning[]; [key: string]: unknown }

/**
 * The answer of a linter seam: validated results of the files it was asked about, or why it could not complete. `graph` is, for ESLint, the project-graph
 * snapshot each canon's graph rules built in the child, by canon name: the records of the `graph` step are written from it instead of building the graph again.
 */
export interface LinterOutcome<R> { results: R[]; errors: string[]; graph?: Readonly<Record<string, GraphSnapshot>> | undefined }

/** Everything one side's cached lint needs. */
export interface LintSideInput {
  session: CheckSession;
  side: string;
  /** The absolute side folder, where the linters run from. */
  sideRoot: string;
  /** The canon scope of the side, enumerated afresh: side-relative posix source files. */
  scope: readonly string[];
  /** The stylesheets stylelint judges (fe only): side-relative posix; empty otherwise. */
  stylesheets: readonly string[];
  /** The ESLint canon, its grammar family, in config order. */
  canons: readonly CanonDeclarations[];
  /** The stylelint canon; null when the side has no stylesheet judge. */
  styleCanon: CanonDeclarations | null;
  /** The app's own TypeScript, for the import graph. */
  typescript: () => Ts;
  /**
   * The generated code of the app that git does not track, app-relative posix (codegen.mts). The typed rules read it through the program, so what lies in the side is part of it as a
   * tracked file is: one that changes, appears or goes dirties what imports it.
   */
  generated: readonly string[];
  /** The merge-base of HEAD with the base branch (what the size-growth rules compare with), or a marker when there is none; `git` inputs depend on it. */
  gitToken?: string;
  /** Set for `--fresh` or a full decision: ignore the records and rewrite them. */
  full: string | null;
  /** Whether this run may write the side's records. */
  write: boolean;
  /**
   * ESLint over `files` (side-relative), or over the whole requested scope when null; results already validated and with app-relative messages. With `stream`
   * (always with a list) the child appends each batch of results to that journal file as it judges them (`STREAM_BATCH` files at a time), so a run cut short
   * keeps them.
   */
  eslint: (files: readonly string[] | null, stream?: LintJournal, ask?: EslintAsk) => Promise<LinterOutcome<EslintResult>>;
  /** What the rules installed now are made of; an error when it cannot be read (the side is then judged whole). Absent, the caller vouches that no rule moved. */
  rules?: RuleTable | { readonly error: string };
  /** The digest of the stylesheet judge: its code, data and tools. */
  styleRules?: string;
  /** The side-relative to app-relative rewrite of a message (the launcher applies it to every result it returns); applied to journaled results, which are raw. */
  relativize?: ((message: string) => string) | undefined;
  /** stylelint over `files`, or over the whole glob when null. Absent when the side has no stylesheet judge. */
  stylelint: ((files: readonly string[] | null) => Promise<LinterOutcome<StylelintResult>>) | null;
}

/** What one side's lint reports back to the verb. */
export interface LintSideOutcome {
  eslint: EslintResult[];
  stylelint: StylelintResult[];
  errors: string[];
  stats: LintSideStats;
}
/** The counts and the reason of a side, for the family line. */
export interface LintSideStats {
  mode: 'full' | 'diff';
  reason: string;
  checked: number;
  reused: number;
  newFindings: number;
  knownFindings: number;
  fixedFindings: number;
  written: boolean;
}

// ---------------------------------------------------------------------------------------------------- findings <-> records

const byLocation = (a: { line: number; column: number; rule: string; message: string; end: number }, b: { line: number; column: number; rule: string; message: string; end: number }): number =>
  a.line - b.line || a.column - b.column || (a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0) || (a.message < b.message ? -1 : a.message > b.message ? 1 : 0) || a.end - b.end;

/** By rule, the digest of what its declared cross-file inputs hold for one file. */
export type CrossDigests = Readonly<Record<string, string>>;

interface Located { line: number; column: number; rule: string; message: string; end: number }

/** The findings of a record in the order they are stored, with their end lines. */
function fromEslint(side: string, file: string, result: EslintResult): { findings: Finding[]; ends: number[] } {
  const located: Located[] = result.messages.map((message) => ({
    line: message.line ?? 0, column: message.column ?? 0, rule: message.ruleId ?? NO_RULE, message: message.message, end: message.endLine ?? 0,
  }));
  located.sort(byLocation);
  return { findings: located.map((entry): Finding => ({ path: `${side}/${file}`, line: entry.line, column: entry.column, rule: entry.rule, message: entry.message })), ends: located.map((entry) => entry.end) };
}

function fromStylelint(side: string, file: string, result: StylelintResult): { findings: Finding[]; ends: number[] } {
  const located: Located[] = result.warnings.map((warning) => ({
    line: warning.line ?? 0, column: warning.column ?? 0, rule: warning.rule || 'stylelint-error', message: warning.text, end: warning.endLine ?? 0,
  }));
  located.sort(byLocation);
  return { findings: located.map((entry): Finding => ({ path: `${side}/${file}`, line: entry.line, column: entry.column, rule: entry.rule, message: entry.message })), ends: located.map((entry) => entry.end) };
}

const endsOf = (record: CacheRecord): number[] => {
  const data = record.data;
  const ends = data !== null && typeof data === 'object' && !Array.isArray(data) ? (data as { [key: string]: JsonValue })['ends'] : undefined;
  return Array.isArray(ends) ? ends.map((value) => (typeof value === 'number' ? value : 0)) : [];
};

/** The digest of each rule's declared inputs a record was judged with; empty for a file no declaration applies to, undefined for a record of another shape. */
const crossOf = (record: CacheRecord): CrossDigests | undefined => {
  const cross = dataOf(record)['cross'];
  if (cross === undefined) return {};
  return cross !== null && typeof cross === 'object' && !Array.isArray(cross) && Object.values(cross).every((value) => typeof value === 'string') ? cross as Record<string, string> : undefined;
};
const crossData = (cross: CrossDigests | undefined): { cross?: Record<string, string> } => (cross === undefined || Object.keys(cross).length === 0 ? {} : { cross: { ...cross } });
/** The rules whose declared inputs differ between two digests of one file. */
const movedInputs = (before: CrossDigests, now: CrossDigests): string[] => [...new Set([...Object.keys(before), ...Object.keys(now)])].filter((rule) => before[rule] !== now[rule]);

/** The ESLint result a record stands for, each finding at the severity the installed canon gives its rule now (`canonSeverity`). */
export function toEslint(sideRoot: string, file: string, record: CacheRecord, severityOf: (rule: string | null) => 1 | 2): EslintResult {
  const ends = endsOf(record);
  return {
    filePath: path.join(sideRoot, file),
    messages: record.findings.map((finding, at): EslintMessage => {
      const ruleId = finding.rule === NO_RULE ? null : finding.rule;
      return { ruleId, message: finding.message, line: finding.line, column: finding.column, ...((ends[at] ?? 0) > 0 ? { endLine: ends[at] as number } : {}), severity: severityOf(ruleId) };
    }),
  };
}

function toStylelint(sideRoot: string, file: string, record: CacheRecord): StylelintResult {
  const ends = endsOf(record);
  return {
    source: path.join(sideRoot, file),
    warnings: record.findings.map((finding, at): StylelintWarning => ({
      rule: finding.rule === 'stylelint-error' ? '' : finding.rule, text: finding.message, line: finding.line, column: finding.column,
      ...((ends[at] ?? 0) > 0 ? { endLine: ends[at] as number } : {}), severity: 'error',
    })),
  };
}

const keyOf = (finding: Finding): string => `${finding.path}\0${finding.line}\0${finding.column}\0${finding.rule}\0${finding.message}`;

// ---------------------------------------------------------------------------------------------------- cross-file inputs

/** The anchored expressions of a glob (braces expanded). */
const expressions = (glob: string): RegExp[] => braceVariants(glob).map((variant) => globExpression(variant));
const matchesAny = (patterns: readonly RegExp[], file: string): boolean => patterns.some((pattern) => pattern.test(file));

/**
 * By rule, the digest of what the declared cross-file inputs of `file` hold now, so a moved input judges the rule that reads it again and no other: for each declaration that applies, the matching paths of the app with
 * their hashes (`content`) or alone (`exists`). Empty when no declaration applies. `paths` are app-relative; side-relative globs are
 * resolved below `<side>/`, so a glob may step out of the side with `../` to the app root.
 */
export function crossDigestFactory(options: {
  side: string;
  declarations: readonly CrossFileInput[];
  paths: readonly string[];
  hashOf: (appRelative: string) => string | undefined;
  /** The state of git history the `git` inputs stand for (the merge-base with the base branch); changes when the base moves. */
  gitToken?: string;
  /** The line count of a side-relative file, for the `git` inputs that matter only above a size. */
  lineCountOf?: (file: string) => number;
}): (file: string) => CrossDigests {
  const { side, declarations, paths, hashOf } = options;
  // a declaration stands by what it says, never by its place in the list: one more declaration leaves the digests of the files it does not apply to
  const compiled = declarations.map((declaration) => ({ declaration, applies: declaration.appliesTo.flatMap(expressions), name: `${declaration.rule}:${declaration.kind}:${declaration.relativeTo}:${declaration.globs.join('|')}` }));
  const cache = new Map<string, string>();
  const matched = (index: number, directory: string): string => {
    const declaration = (declarations[index] as CrossFileInput);
    const key = `${index}\0${declaration.relativeTo === 'file' ? directory : ''}`;
    const known = cache.get(key);
    if (known !== undefined) return known;
    const base = declaration.relativeTo === 'file' ? path.posix.join(side, directory) : side;
    const resolved = declaration.globs.map((glob) => path.posix.normalize(path.posix.join(base, glob)));
    const patterns = resolved.flatMap(expressions);
    // a glob can only match below the folder in front of its first wildcard; testing the other paths would cost a regular expression each
    const roots = resolved.flatMap((glob) => braceVariants(glob)).map((glob) => (glob.search(/[*?]/) < 0 ? glob : glob.slice(0, glob.search(/[*?]/))).replace(/[^/]*$/, ''));
    const lines = paths.filter((candidate) => roots.some((root) => candidate.startsWith(root)) && matchesAny(patterns, candidate)).sort()
      .map((candidate) => (declaration.kind === 'content' ? `${candidate}\0${hashOf(candidate) ?? 'absent'}` : candidate));
    const digest = hashText(lines.join('\n'));
    cache.set(key, digest);
    return digest;
  };
  return (file) => {
    const parts: Record<string, Record<string, string>> = {};
    compiled.forEach((entry, index) => {
      if (entry.declaration.kind === 'program' || !matchesAny(entry.applies, file)) return;
      if (entry.declaration.kind === 'git') {
        const long = (options.lineCountOf?.(file) ?? Number.POSITIVE_INFINITY) > (entry.declaration.minLines ?? 0);
        (parts[entry.declaration.rule] ??= {})[entry.name] = long ? `git:${options.gitToken ?? ''}` : 'short';
        return;
      }
      const targets = entry.declaration.targets?.(file);
      if (targets !== undefined) {
        const lines = targets.map((target) => path.posix.join(side, posix(target))).sort().map((candidate) => `${candidate}\0${hashOf(candidate) ?? 'absent'}`);
        (parts[entry.declaration.rule] ??= {})[entry.name] = hashText(lines.join('\n'));
      } else (parts[entry.declaration.rule] ??= {})[entry.name] = matched(index, path.posix.dirname(file) === '.' ? '' : path.posix.dirname(file));
    });
    return Object.fromEntries(Object.entries(parts).sort(([a], [b]) => (a < b ? -1 : 1)).map(([rule, inputs]) => [rule, combineHashes(inputs).slice(0, 16)]));
  };
}

// ---------------------------------------------------------------------------------------------------- the rules a file owes

/** The stamp of the rule table a record was judged under. */
const stampIn = (record: CacheRecord): string | undefined => {
  const stamp = dataOf(record)['rules'];
  return typeof stamp === 'string' ? stamp : undefined;
};

const lintDigest = (value: string | undefined): boolean => value !== undefined && /^[0-9a-f]{16}$/u.test(value);

/** A union can hold the same verdict under two judges or two sets of declared inputs. Keep the original line for
 * today's context only when every other field agrees. A disagreement within one context still rejects the group. */
function recoverLintUnion(
  records: readonly CacheRecord[], valid: Map<string, CacheRecord>, hashOf: (file: string) => string | undefined,
  field: 'rules' | 'cross', matches: (record: CacheRecord) => boolean,
): void {
  const groups = new Map<string, CacheRecord[]>();
  for (const record of records) {
    if (valid.has(record.path) || record.hash !== hashOf(record.path)) continue;
    const group = groups.get(record.path) ?? [];
    group.push(record);
    groups.set(record.path, group);
  }
  const complete = (record: CacheRecord): boolean => {
    if (field === 'rules') return lintDigest(stampIn(record));
    const inputs = crossOf(record);
    return inputs !== undefined && Object.keys(inputs).length > 0 && Object.values(inputs).every(lintDigest);
  };
  const rest = (record: CacheRecord): string => {
    const names = field === 'cross' ? Object.keys(crossOf(record) ?? {}).sort() : undefined;
    return canonicalJson({ ...record, data: { ...dataOf(record), [field]: names } });
  };
  for (const [file, group] of groups) {
    if (group.length < 2 || !group.every(complete)) continue;
    const current = group.filter(matches);
    if (current.length !== 1 || current[0] === undefined) continue;
    const expected = rest(current[0]);
    if (group.every((record) => rest(record) === expected)) valid.set(file, current[0]);
  }
}

/** A record under the table `stamp`, without the findings of `gone` and with those of `result`, in the order a whole run stores them. */
function restamped(side: string, file: string, record: CacheRecord, stamp: string | undefined, gone: ReadonlySet<string>, cross: CrossDigests | undefined, result: EslintResult | undefined, noted: ReadonlySet<string>): CacheRecord {
  if (stamp === undefined && result === undefined) return record;
  const ends = endsOf(record);
  const kept = record.findings.map((finding, at): Located => ({ line: finding.line, column: finding.column, rule: finding.rule, message: finding.message, end: ends[at] ?? 0 })).filter((entry) => !gone.has(entry.rule));
  const added = result === undefined ? [] : fromEslint(side, file, result);
  const fresh = Array.isArray(added) ? [] : added.findings.map((finding, at): Located => ({ line: finding.line, column: finding.column, rule: finding.rule, message: finding.message, end: added.ends[at] ?? 0 }));
  const all = [...kept, ...fresh].sort(byLocation);
  return {
    ...record, findings: all.map((entry): Finding => ({ path: `${side}/${file}`, line: entry.line, column: entry.column, rule: entry.rule, message: entry.message })),
    data: { ends: all.map((entry) => entry.end), ...crossData(cross), ...(stamp === undefined ? {} : { rules: stamp }), ...notesData(noted.size === 0 ? undefined : notesFrom(result, notesOf(record) ?? ([...noted].every((rule) => gone.has(rule)) ? [] : undefined), gone, noted)) },
  };
}

/** Rules that were handed code of the same files, `digest` standing for what these held. */
interface Notes { readonly rules: readonly string[]; readonly files: readonly string[] }
/** A walk a rule named through the door of its canon (`lib/foreign.ts`): globs of side paths, and words of which a source holds at least one. It is noted as `?` and its JSON. */
interface SourceQuery { readonly paths: readonly string[]; readonly words?: readonly string[] }
const QUERY = '?';
/** The query a note entry spells, or undefined for one of another shape: then the record says nothing. */
function queryOf(entry: string): SourceQuery | undefined {
  let value: unknown;
  try { value = JSON.parse(entry.slice(QUERY.length)); } catch { return undefined; }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const { paths, words, ...rest } = value as { [key: string]: unknown };
  const texts = (list: unknown): list is string[] => Array.isArray(list) && list.every((one) => typeof one === 'string' && one !== '');
  return Object.keys(rest).length === 0 && texts(paths) && (words === undefined || texts(words)) ? { paths, ...(words === undefined ? {} : { words }) } : undefined;
}
/** A word taken under another name, as the door reads it: a file that uses the new name does not spell the word, so no word can tell the files apart. */
const renames = (word: string): RegExp => new RegExp(`\\b${word.replace(/[$]/gu, '\\$')}\\s+as\\s+(?!${word.replace(/[$]/gu, '\\$')}\\b)[A-Za-z_$]|\\bexport\\s+(?:default|=)\\s+${word.replace(/[$]/gu, '\\$')}\\b|\\bimport\\s+[\\w$]+\\s*=\\s*[\\w$.]*\\b${word.replace(/[$]/gu, '\\$')}\\b`, 'u');

/** The notes of a record, or undefined for one that holds none: then nobody knows what its rules read. */
function notesOf(record: CacheRecord): (Notes & { readonly digest?: string })[] | undefined {
  const notes = dataOf(record)['notes'], texts = (value: JsonValue | undefined): value is string[] => Array.isArray(value) && value.every((entry) => typeof entry === 'string');
  if (!Array.isArray(notes)) return undefined;
  const read = notes.flatMap((entry) => { const { rules, files, digest } = (entry ?? {}) as { readonly [key: string]: JsonValue }; return texts(rules) && texts(files) && files.every((file) => !file.startsWith(QUERY) || queryOf(file) !== undefined) ? [{ rules, files, ...(typeof digest === 'string' ? { digest } : {}) }] : []; });
  return read.length === notes.length ? read : undefined;
}
/** The notes of a verdict: what `result` says of the rules it ran, over what `before` holds of the others; only of `noted` rules, for the rest stand by more than notes. */
function notesFrom(result: EslintResult | undefined, before: readonly Notes[] | undefined, gone: ReadonlySet<string>, noted: ReadonlySet<string>): Notes[] | undefined {
  if (before === undefined || (result !== undefined && result.foreign === undefined)) return undefined;
  const byRule = new Map([...before.flatMap(({ rules, files }) => rules.filter((rule) => !gone.has(rule)).map((rule) => [rule, files] as const)), ...Object.entries(result?.foreign ?? {})].filter(([rule]) => noted.has(rule)));
  const groups = new Map<string, { rules: string[]; files: readonly string[] }>();
  for (const [rule, files] of [...byRule].sort(([a], [b]) => (a < b ? -1 : 1))) { const key = files.join('\n'), group = groups.get(key) ?? { rules: [], files }; group.rules.push(rule); groups.set(key, group); }
  return [...groups.values()];
}

const notesData = (notes: readonly Notes[] | undefined): { notes?: JsonValue } => (notes === undefined ? {} : { notes: notes as unknown as JsonValue });

/** The name a record gives a message of the linter that names no rule. */
const NO_RULE = 'eslint-error';
/** How many causes the line of a side names, the ones with the most files first. */
const CAUSES_SHOWN = 6;
/** A comment that configures the linter for its file. */
const INLINE_CONFIG = /eslint-(?:disable|enable)|\/\*\s*eslint(?:-env)?\s/u;

/** The files a rule that reads the whole program can report on: those its `program` declarations name, every file when it declares none. */
function programScope(canons: readonly CanonDeclarations[], textOf: (file: string) => string): (rule: string, file: string) => boolean {
  const declared = canons.flatMap((canon) => canon.crossFileInputs ?? []).filter((input) => input.kind === 'program').map((input) => ({ rule: input.rule, applies: input.appliesTo.flatMap(expressions), mentions: input.mentions }));
  return (rule, file) => {
    const own = declared.filter((input) => rule === input.rule || rule.endsWith(`/${input.rule}`));
    return own.length === 0 || own.some((input) => matchesAny(input.applies, file) && (input.mentions === undefined || input.mentions.some((word) => textOf(file).includes(word))));
  };
}

// ---------------------------------------------------------------------------------------------------- the app's TypeScript

/** The TypeScript the app installed, resolved from the side folder like the linters are (not this package's own copy). */
export function loadAppTypeScript(sideRoot: string): Ts {
  const require = createRequire(path.join(sideRoot, 'package.json'));
  return require('typescript') as Ts;
}

// ---------------------------------------------------------------------------------------------------- one side

const readText = (file: string): string | null => {
  try { return fs.readFileSync(file, 'utf8'); } catch { return null; }
};
const isFile = (file: string): boolean => {
  try { return fs.statSync(file).isFile(); } catch { return false; }
};
const isDirectory = (folder: string): boolean => {
  try { return fs.statSync(folder).isDirectory(); } catch { return false; }
};

/**
 * What the import graph reads of the disk, remembered for the build: a side's thousands of files probe the same few hundred folders and
 * candidate paths while resolving their imports, and the tree does not change while the graph is built.
 */
export function graphHost(ts: Ts, sideRoot: string, hashOf: (file: string) => string | null, installsOf?: GraphHost['installsOf']): GraphHost {
  const files = new Map<string, boolean>(), folders = new Map<string, boolean>();
  const remembered = (known: Map<string, boolean>, ask: (path: string) => boolean) => (path: string): boolean => {
    let answer = known.get(path);
    if (answer === undefined) { answer = ask(path); known.set(path, answer); }
    return answer;
  };
  return { ts, sideRoot, readText, fileExists: remembered(files, isFile), directoryExists: remembered(folders, isDirectory), hashOf, ...(installsOf === undefined ? {} : { installsOf }) };
}

const DEPENDENCY_SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const;

/** How a manifest decides what a module below it is and what an import resolves to; TypeScript reads it for every file, and no rule declares it. */
const RESOLUTION_FIELDS = ['type', 'imports', 'exports', 'workspaces', 'main', 'types', 'typings', 'typesVersions', 'name'] as const;
const resolutionOf = (text: string | null): string => {
  let manifest: Record<string, unknown>;
  try { manifest = JSON.parse(text ?? '') as Record<string, unknown>; } catch { return 'unread'; }
  return hashText(JSON.stringify(RESOLUTION_FIELDS.map((field) => manifest[field] ?? null))).slice(0, 16);
};

/**
 * How TypeScript reads the files below the folder of `file`, a `tsconfig.json`: its settings and those of every config it extends or refers to, in one digest, and the packages
 * they take in by name (`types`). A config that cannot be read counts as such, so the day it can be the digest moves.
 */
function compilerConfig(ts: typeof TypeScript, file: string, seen: ReadonlySet<string> = new Set()): { digest: string; types: string[] } {
  const text = seen.has(file) ? null : readText(file), folder = path.dirname(file);
  if (text === null) return { digest: seen.has(file) ? 'seen' : 'absent', types: [] };
  const config = (ts.parseConfigFileTextToJson(file, text).config ?? {}) as { extends?: unknown; references?: unknown; compilerOptions?: { types?: unknown } };
  const inside = new Set([...seen, file]), listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [value]);
  const found = (name: string): string => {
    const at = path.resolve(folder, name);
    const tries = /^\.|^[\\/]|^[a-z]:/iu.test(name) ? [at, `${at}.json`, path.join(at, 'tsconfig.json')] : [];
    const local = tries.find(isFile);
    if (local !== undefined || tries.length > 0) return local ?? at;
    for (const spec of [name, `${name}.json`, `${name}/tsconfig.json`]) try { return createRequire(file).resolve(spec); } catch { /* the next form of the name */ }
    return path.join(folder, 'node_modules', name);
  };
  // Unlike extends, a project reference is always a path relative to its referring file, even without './'.
  const bases = listOf(config.extends).filter((name): name is string => typeof name === 'string').map(found);
  const projects = listOf(config.references).map((entry) => (entry as { path?: unknown } | undefined)?.path)
    .filter((name): name is string => typeof name === 'string')
    .map((name) => path.normalize(ts.resolveProjectReferencePath({ path: path.resolve(folder, name) })));
  const further = [...bases, ...projects].map((target) => compilerConfig(ts, target, inside));
  return {
    digest: hashText([canonicalJson(config as JsonValue), ...further.map((entry) => entry.digest)].join('\n')).slice(0, 16),
    types: [...listOf(config.compilerOptions?.types).filter((name): name is string => typeof name === 'string'), ...further.flatMap((entry) => entry.types)],
  };
}

/** What of a workspace package its importers can read: its sources, data and manifest, no spec. */
const PACKAGE_SOURCE = /(?<!\.(?:spec|test))\.(?:[cm]?[jt]sx?|json)$/u;

/**
 * One digest per workspace package of the app, by name. The lockfile holds it as a link, which stays the same whatever the package holds, and its types can come from an output git
 * does not track; what stands for it is its own files and those of the workspace packages it depends on.
 */
function workspaceDigests(root: string, locked: Readonly<Record<string, LockEntry>>, paths: readonly string[], hashOf: (file: string) => string | undefined): Map<string, string> {
  const folders = new Map(Object.entries(locked).flatMap(([key, entry]) => (entry.link === true && entry.resolved !== undefined && lockPackageName(key) !== null ? [[lockPackageName(key) as string, `${posix(entry.resolved)}/`] as const] : [])));
  const own = new Map([...folders].map(([name, folder]) => [name, combineHashes(Object.fromEntries(paths.filter((file) => file.startsWith(folder) && PACKAGE_SOURCE.test(file)).map((file) => [file, hashOf(file) ?? 'absent'])))]));
  const needs = new Map([...folders].map(([name, folder]) => {
    const text = readText(path.join(root, folder, 'package.json'));
    let manifest: Partial<Record<(typeof DEPENDENCY_SECTIONS)[number], object>> = {};
    try { manifest = text === null ? {} : JSON.parse(text) as typeof manifest; } catch { /* a manifest no tool can read: its text is in the digest */ }
    return [name, DEPENDENCY_SECTIONS.flatMap((section) => Object.keys(manifest[section] ?? {})).filter((need) => folders.has(need))];
  }));
  const reached = (name: string, found = new Set<string>()): Set<string> => {
    if (!found.has(name)) { found.add(name); for (const need of needs.get(name) ?? []) reached(need, found); }
    return found;
  };
  return new Map([...folders.keys()].map((name) => [name, combineHashes(Object.fromEntries([...reached(name)].map((one) => [one, own.get(one) ?? ''])))]));
}

/** Of the ignored output folders, what a framework or a tool writes for itself: every one but `dist`, where a workspace package's own build lands. */
const NOT_PUBLISHED: ReadonlySet<string> = new Set([...OUTPUTS].filter((name) => name !== 'dist'));
/** The declaration Next writes beside an app, which names the type folder of whichever of `next build` and `next dev` ran last. */
const NEXT_ENV = 'next-env.d.ts';

/**
 * The declarations the workspace packages a lint of `side` reads were built to, by content; no framework build output, which would differ before and after a build, and none of
 * a package only the other side reads: this lint does not build it, so what lies there is left from another run.
 */
function builtDeclarations(root: string, locked: Readonly<Record<string, LockEntry>>, paths: readonly string[], side: string): string {
  const built = builtPackagesOf(root, paths), read = new Set(builtPackagesOfSide(root, paths, built, side));
  const unread = new Set(built.filter((pkg) => !read.has(pkg)).map((pkg) => pkg.dir));
  const lines: string[] = [];
  const visit = (folder: string): void => {
    let entries: fs.Dirent[] = [];
    try { entries = fs.readdirSync(path.join(root, folder), { withFileTypes: true }); } catch { /* a package that is not there was built to nothing */ }
    for (const entry of entries) {
      const at = `${folder}/${entry.name}`;
      if (entry.isDirectory()) { if (!NOT_PUBLISHED.has(entry.name)) visit(at); } else if (/\.d\.[cm]?ts$/u.test(entry.name) && entry.name !== NEXT_ENV) lines.push(`${at}\0${hashFile(path.join(root, at)) ?? 'absent'}`);
    }
  };
  for (const folder of new Set(Object.values(locked).flatMap((entry) => (entry.link === true && entry.resolved !== undefined ? [posix(entry.resolved)] : [])))) if (!unread.has(folder)) visit(folder);
  return hashText(lines.sort().join('\n'));
}

/** Fields of a manifest no lint rule reads: what a person reads, what npm runs, and the package's own number. */
const UNREAD_FIELDS: ReadonlySet<string> = new Set(['description', 'scripts', 'version']);

/**
 * What a lint rule can read of an app's own manifest (the app root's or a side's `package.json`, which the canons name as a cross-file input): the manifest with each
 * dependency's version range reduced to what a rule can tell apart, a workspace, file or link reference (`workspace:`, `file:`, `link:`), an alias (`npm:<name>`) or
 * a plain registry range. A canon reads the names, the workspaces and these references from it, never a registry version, so raising a pin (`@starci/hfs`, `starci-harness`,
 * any library) leaves this digest and every file's cross-file input unchanged, while adding, removing or renaming a dependency, a `workspaces` entry or a reference does
 * not. Undefined for a text that is not a JSON object (the file's own hash stands then).
 */
export function manifestIdentity(text: string): string | undefined {
  let manifest: unknown;
  try { manifest = JSON.parse(text); } catch { return undefined; }
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) return undefined;
  const reduced: Record<string, unknown> = Object.fromEntries(Object.entries(manifest).filter(([key]) => !UNREAD_FIELDS.has(key) && !key.startsWith('//')));
  for (const section of DEPENDENCY_SECTIONS) {
    const declared = reduced[section];
    if (declared === null || typeof declared !== 'object' || Array.isArray(declared)) continue;
    reduced[section] = Object.fromEntries(Object.entries(declared as Record<string, unknown>).map(([name, range]) => {
      return [name, typeof range === 'string' ? withoutRange(range) : 'other'];
    }));
  }
  return hashText(canonicalJson(reduced));
}

/** What a dependency's entry says without the version it asks for: an alias, a workspace, file or link reference, or a plain range. */
const withoutRange = (written: string): string => {
  const alias = /^npm:((?:@[^/]+\/)?[^@]+)(?:@|$)/u.exec(written)?.[1];
  return alias === undefined ? /^(?:workspace|file|link):/u.exec(written)?.[0] ?? 'range' : `npm:${alias}`;
};

/**
 * The digest of everything a manifest says to a rule that may read any of it, only not what a person reads, what npm runs (kept apart, scriptsOf) and the package's own number. A rule of a plugin from elsewhere may tell the
 * ranges of the manifests above a file apart, which `ranges` asks for; none knows a package of ours, and our canons read no version, so the range of an @starci package never counts.
 */
function manifestContent(text: string, ranges: boolean): string {
  let manifest: unknown;
  try { manifest = JSON.parse(text); } catch { return hashText(text); }
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) return hashText(text);
  const said = (name: string, value: unknown): unknown => {
    if (typeof value === 'string') return ranges && !name.startsWith('@starci/') ? value : withoutRange(value);
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).map(([inner, entry]) => [inner, said(inner === '.' ? name : inner, entry)])) : value;
  };
  const fields = Object.entries(manifest).filter(([key]) => !UNREAD_FIELDS.has(key) && !key.startsWith('//'));
  return hashText(canonicalJson(Object.fromEntries(fields.map(([key, value]) => [key, key === 'overrides' || (DEPENDENCY_SECTIONS as readonly string[]).includes(key) ? said(key, value) : value])) as JsonValue));
}

/** The digest of what npm runs by a manifest. */
const scriptsOf = (text: string | null): string => {
  try { return hashText(JSON.stringify((JSON.parse(text ?? '') as { scripts?: unknown } | null)?.scripts ?? null)).slice(0, 16); } catch { return 'unread'; }
};

/** The surface with the hidden types in it a record keeps, or undefined: the file is then read again. */
const insideIn = (value: JsonValue | undefined): Surface | undefined => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const { api, open, refs } = value as { [key: string]: JsonValue };
  return { api: typeof api === 'string' ? api : undefined, open: open !== false, refs: Array.isArray(refs) ? refs.filter((entry): entry is string => typeof entry === 'string') : undefined };
};
/** A record's `data` object, or an empty one. */
const dataOf = (record: CacheRecord): { readonly [key: string]: JsonValue } => (record.data !== null && typeof record.data === 'object' && !Array.isArray(record.data) ? record.data as { [key: string]: JsonValue } : {});

/**
 * The graph findings of every canon that publishes graph rules, merged by file and sorted. A canon whose snapshot the ESLint child handed out (`handed`, by
 * canon name) is not asked to build its graph again; any other canon builds it through its `projectGraph`.
 */
export function mergedSnapshot(sideRoot: string, canons: readonly CanonDeclarations[], handed?: Readonly<Record<string, GraphSnapshot>>): Record<string, GraphFinding[]> | null {
  const merged: Record<string, GraphFinding[]> = {};
  for (const canon of canons) {
    if (!canon.graphRules) continue;
    const given = handed?.[canon.name];
    if (given === undefined && canon.projectGraph === null) return null;
    const { byFile } = given ?? (canon.projectGraph as NonNullable<CanonDeclarations['projectGraph']>)({ repoRoot: sideRoot });
    for (const [file, findings] of Object.entries(byFile)) merged[posix(file)] = [...(merged[posix(file)] ?? []), ...findings];
  }
  for (const list of Object.values(merged)) list.sort((a, b) => a.line - b.line || a.column - b.column || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0) || (a.message < b.message ? -1 : a.message > b.message ? 1 : 0));
  return merged;
}

const graphRecordFindings = (side: string, file: string, findings: readonly GraphFinding[]): Finding[] =>
  sortFindings(findings.map((finding): Finding => ({ path: `${side}/${file}`, line: finding.line, column: finding.column, rule: finding.code, message: finding.message })));

/**
 * Judges one side: ESLint (and, for fe, stylelint) over what the records cannot vouch for, the records of the rest, and the new records.
 * Never throws for a tool failure: those come back in `errors`, and a side with an error stores nothing.
 */
export function lintSide(input: LintSideInput, clean: Map<string, string>): Promise<void>;
export function lintSide(input: LintSideInput, clean: undefined, held: Map<string, EslintResult>): Promise<void>;
export function lintSide(input: LintSideInput): Promise<LintSideOutcome>;
export async function lintSide(input: LintSideInput, clean?: Map<string, string>, held?: Map<string, EslintResult>): Promise<LintSideOutcome | void> {
  const { session, side, sideRoot, scope, stylesheets } = input;
  const scopeSet = new Set(scope);
  const styleSet = new Set(stylesheets);
  const folder = `lint/${side}`;
  const prefix = `${side}/`;
  const errors: string[] = [];
  const abs = (file: string): string => path.join(sideRoot, file);

  // what the tree holds now
  const memo = new Map<string, string | undefined>();
  const hashOf = (file: string): string | undefined => {
    if (!memo.has(file)) memo.set(file, session.index.hashOf(path.posix.normalize(`${prefix}${file}`)) ?? hashFile(abs(file)));
    return memo.get(file);
  };
  const trackedHere = session.index.paths.filter((entry) => entry.startsWith(prefix)).map((entry) => entry.slice(prefix.length));
  const generated = input.generated.filter((file) => file.startsWith(prefix)).map((file) => file.slice(prefix.length));
  const sidePaths = [...new Set([...trackedHere, ...scope, ...stylesheets, ...generated])].sort();
  const sideKey = combineHashes(Object.fromEntries(sidePaths.map((file) => [file, hashOf(file) ?? 'absent'])));
  // a new file beside the sides (a workspace package's source) can be what an import finds now
  const pathsDigest = hashText([...sidePaths, ...session.index.paths.filter((file) => !/^(?:be|fe)\//u.test(file) && PACKAGE_SOURCE.test(file)).map((file) => `../${file}`)].join('\n'));
  const contentHash = (appRelative: string): string | undefined => session.index.hashOf(appRelative) ?? (appRelative.startsWith(prefix) ? hashOf(appRelative.slice(prefix.length)) : hashFile(path.join(session.root, appRelative)));
  // A manifest stands by its identity (manifestIdentity), so a raised pin is no change of any file's cross-file input.
  const identities = new Map<string, string | undefined>();
  const appHash = (appRelative: string): string | undefined => {
    if (path.posix.basename(appRelative) !== 'package.json') return contentHash(appRelative);
    if (!identities.has(appRelative)) {
      const text = readText(path.join(session.root, appRelative));
      identities.set(appRelative, text === null ? undefined : manifestIdentity(text));
    }
    return identities.get(appRelative) ?? contentHash(appRelative);
  };
  const appPaths = [...new Set([...session.index.paths, ...scope.map((file) => `${prefix}${file}`), ...stylesheets.map((file) => `${prefix}${file}`)])];

  // what the cache holds
  const stored = session.records(folder);
  const ofStep = (step: string): CacheRecord[] => stored.filter((record) => record.step === step);
  const priorEslint = ofStep(LINT_STEPS.eslint), priorStyle = ofStep(LINT_STEPS.stylelint);
  const validEslint = new Map(reconcile(priorEslint, hashOf).map((record) => [record.path, record]));
  const validStyle = new Map(reconcile(priorStyle, hashOf).map((record) => [record.path, record]));
  const metas = ofStep(LINT_STEPS.meta).filter((record) => record.path === SIDE_RECORD);
  const meta = metas[0];
  const metaData = meta === undefined ? {} : dataOf(meta);
  /** What every side record says under `field`, by name: two branches whose records git joined bring one each, and a record may have been judged under either. */
  const recordedIn = (field: string): (Readonly<Record<string, JsonValue>> | null)[] => metas.map((record) => { const value = dataOf(record)[field]; return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, JsonValue> : null; });
  /** The names whose digest in any side record is not the one of `now`. */
  const movedIn = (field: string, now: Readonly<Record<string, string>>): string[] => [...new Set(recordedIn(field).flatMap((before) => [...new Set([...Object.keys(now), ...Object.keys(before ?? {})])].filter((name) => before?.[name] !== now[name])))];
  // the manifests and the configs TypeScript resolves and reads the side's modules by: the root's and those of the side, by the folder they rule
  const ruling = (name: string): string[] => session.index.paths.filter((file) => file === name || (file.startsWith(prefix) && path.posix.basename(file) === name)).map((file) => (file === name ? '..' : path.posix.dirname(file.slice(prefix.length))));
  const manifestFolders = ruling('package.json');
  /** The manifests of the app that rule no file of the side: a workspace package beside it, the other side. */
  const manifestsBeside = session.index.paths.filter((file) => path.posix.basename(file) === 'package.json' && file !== 'package.json' && !file.startsWith(prefix)).map((file) => `../${path.posix.dirname(file)}`);
  const configs = input.rules === undefined ? [] : ruling('tsconfig.json').map((folder) => [folder, compilerConfig(input.typescript(), abs(path.posix.join(folder, 'tsconfig.json')))] as const);
  const resolution: Record<string, string> = Object.fromEntries([...manifestFolders, ...manifestsBeside].map((folder) => [folder, resolutionOf(readText(abs(path.posix.join(folder, 'package.json'))))]));
  const compilers: Record<string, string> = Object.fromEntries(configs.map(([folder, config]) => [folder, config.digest]));
  const movedFolders = input.rules === undefined ? [] : [...movedIn('manifests', resolution), ...movedIn('compilers', compilers)];
  // the packages the side imports, by what their declarations say: a bump re-lints the files that import the package, not the side, unless it speaks to every file
  const locked = lockEntries(session.root);
  const installed = new Map([...packageDigests(locked, session.root), ...workspaceDigests(session.root, locked, [...session.index.paths, ...input.generated], contentHash)]);
  // what a workspace package was built to stands beside its sources: git does not hold it, and the compiler reads it
  // the lockfile says what should be installed, npm's record what is: a raise that is pulled and not installed yet is judged on the old packages, and its verdicts stand under these
  const differing = installDifferences(session.root, locked), present = { ...locked, ...installedEntries(session.root) };
  const installsKey = combineHashes({ ...Object.fromEntries(installed), '#built': builtDeclarations(session.root, locked, session.index.paths, side), ...(differing?.length === 0 ? {} : { '#installed': hashText(differing?.join('\n') ?? 'npm left no record') }) });
  /** The folders with installs of their own, deepest first; an app file beside the side finds the root's. */
  const installFolders = [...new Set(Object.keys(present).filter((key) => key.includes('/node_modules/') && !key.startsWith('node_modules/')).map((key) => path.posix.relative(side, key.slice(0, key.indexOf('/node_modules/')))))].filter((folder) => folder !== '').sort((a, b) => b.length - a.length);
  const installsOf = (file: string): string | undefined => installFolders.find((folder) => file.startsWith(`${folder}/`)) ?? (file.startsWith('../') ? '..' : undefined);
  let declared: DeclaredPackages | undefined;
  const typesOf = (names: Iterable<string>): Map<string, string> => {
    const ts = input.typescript(), automatic = Object.keys(present).map(lockPackageName).filter((name): name is string => name?.startsWith('@types/') === true).map((name) => name.slice('@types/'.length));
    declared ??= new DeclaredPackages({ ts, root: session.root, sideRoot, options: compilerOptionsOf(ts, sideRoot, readText, isFile) });
    return declared.typesOf(names, [...automatic, ...configs.flatMap(([, config]) => config.types)]);
  };
  const recordedPackages = recordedIn('packages');
  const knownPackages = new Set(recordedPackages.flatMap((before) => Object.keys(before ?? {})));
  // by package name what its declarations say, with everything they name; nothing is read again while every install is the recorded one, which only npm's record can say
  let types: ReadonlyMap<string, string> = metas.length === 1 && differing !== undefined && metaData['installs'] === installsKey && recordedPackages[0] !== null
    ? new Map(Object.entries(recordedPackages[0] ?? {}).map(([name, digest]) => [name, String(digest)])) : typesOf(knownPackages);
  /** The packages that say something else than some side record holds. */
  const packagesMoved = (): Set<string> => new Set(recordedPackages.flatMap((before) => (before === null ? [AMBIENT] : [...new Set([AMBIENT, ...Object.keys(before)])].filter((name) => before[name] !== types.get(name)))));
  let changedPackages = packagesMoved();
  // the rules: what is installed now, and under what each record was judged
  const table = input.rules !== undefined && !('error' in input.rules) ? input.rules : undefined;
  const stamp = table === undefined ? undefined : stampOf(table);
  const tables = new Map(ofStep(LINT_STEPS.rules).flatMap((record) => {
    const name = record.path.slice(TABLE_FOLDER.length), known = record.path.startsWith(TABLE_FOLDER) ? readTable(record.data, name) : undefined;
    return known === undefined ? [] : [[name, known] as const];
  }));
  const owedByStamp = new Map<string, ReturnType<typeof owedRules>>();
  const owedOf = (record: CacheRecord): ReturnType<typeof owedRules> => {
    if (table === undefined) return { moved: [], removed: [] };
    const under = stampIn(record) ?? '';
    if (!owedByStamp.has(under)) owedByStamp.set(under, under === stamp ? { moved: [], removed: [] } : owedRules(tables.get(under), table));
    return owedByStamp.get(under) ?? null;
  };
  const sourcesKey = combineHashes(Object.fromEntries(sidePaths.filter((file) => /\.(?:[cm]?[jt]sx?|json)$/u.test(file)).map((file) => [file, hashOf(file) ?? 'absent'])));
  const previousFindings = new Set([...priorEslint, ...priorStyle].flatMap((record) => record.findings.map(keyOf)));

  const progress = session.progress.step('lint', `lint ${side}`, scope.length + stylesheets.length);

  // ------------------------------------------------------------------ the plan
  let whole: string | null = input.full;
  let dirtyEslint = new Set<string>();
  let dirtyStyle = new Set<string>();
  let build: GraphBuild | null = null, besideMoved = false;
  /** By file, the digests of what its rules read through its imports: the types, and for the deep rules the content. */
  let reads: ReadonlyMap<string, string> = new Map(), bodies: ReadonlyMap<string, string> = new Map();
  let snapshot: Record<string, GraphFinding[]> | null = null;
  const crossEslint = new Map<string, CrossDigests>();
  const crossStyle = new Map<string, CrossDigests>();

  if (whole === null && input.rules !== undefined && 'error' in input.rules) whole = `the rules of the side cannot be read: ${input.rules.error}`;
  const lineCountOf = (file: string): number => {
    const text = readText(abs(file));
    if (text === null) return 0;
    const lines = text.split(/\r?\n/);
    return lines.at(-1) === '' ? lines.length - 1 : lines.length;
  };
  const crossFor = (canons: readonly CanonDeclarations[]): ((file: string) => CrossDigests) =>
    crossDigestFactory({ side, declarations: canons.flatMap((canon) => canon.crossFileInputs ?? []), paths: appPaths, hashOf: appHash, gitToken: input.gitToken ?? '', lineCountOf });
  const eslintCross = crossFor(input.canons);
  const styleCross = crossFor(input.styleCanon === null ? [] : [input.styleCanon]);
  for (const file of scope) crossEslint.set(file, eslintCross(file));
  for (const file of stylesheets) crossStyle.set(file, styleCross(file));
  /** The rules whose inputs moved since `record` was judged, null for a record that does not say. */
  const inputsMoved = (record: CacheRecord, now: CrossDigests | undefined): string[] | null => { const before = crossOf(record); return before === undefined ? null : movedInputs(before, now ?? {}); };

  const under = (file: string, folders: readonly string[]): boolean => folders.some((folder) => folder === '..' || folder === '.' || file.startsWith(`${folder}/`));
  // what else a rule that opens files by itself may read of the manifests and of the declaration of the app, which it does not declare; what lies beside the side speaks to every file
  const manifestText = (folder: string): string | null => readText(abs(path.posix.join(folder, 'package.json')));
  const everyFolder = [...manifestFolders, ...manifestsBeside], toFolders = (names: readonly string[]): string[] => names.map((folder) => (folder.startsWith('../') ? '..' : folder));
  const dependencies: Record<string, string> = Object.fromEntries(everyFolder.map((folder) => [folder, manifestContent(manifestText(folder) ?? '', !folder.startsWith('../'))]));
  const scripts: Record<string, string> = Object.fromEntries(everyFolder.map((folder) => [folder, scriptsOf(manifestText(folder))]));
  const declaration: Record<string, string> = { '..': session.index.hashOf('hfs.json') ?? 'absent' };
  const undeclaredMoved = table === undefined ? { disk: [], scripts: [], declaration: [] } : { disk: toFolders(movedIn('dependencies', dependencies)), scripts: toFolders(movedIn('scripts', scripts)), declaration: movedIn('declaration', declaration) };
  const styleMoved = input.styleRules !== undefined && stylesheets.length > 0 && metas.some((record) => dataOf(record)['style'] !== input.styleRules);
  const sideUnchanged = whole === null && metas.length === 1 && meta !== undefined && meta.hash === sideKey && !styleMoved && movedFolders.length === 0 && Object.values(undeclaredMoved).every((folders) => folders.length === 0) && (stamp === undefined || (tables.has(stamp) && [...validEslint.values()].every((record) => stampIn(record) === stamp && (table?.noted.length === 0 || notesOf(record) !== undefined)))) && changedPackages.size === 0 && metaData['installs'] === installsKey
    && metaData['paths'] === pathsDigest
    && scope.every((file) => validEslint.has(file)) && stylesheets.every((file) => validStyle.has(file))
    && priorEslint.every((record) => scopeSet.has(record.path)) && priorStyle.every((record) => styleSet.has(record.path))
    // an input may lie outside the side (the root's manifest) or in the history of git, which no key of the side holds
    && [...validEslint].every(([file, record]) => inputsMoved(record, crossEslint.get(file))?.length === 0) && [...validStyle].every(([file, record]) => inputsMoved(record, crossStyle.get(file))?.length === 0)
    // a file the program reads that is no lint source (a JSON module, untracked generated code) is part of the side too
    && ofStep(LINT_STEPS.imports).filter((record) => !scopeSet.has(record.path)).every((record) => hashOf(record.path) === record.hash);

  // A staged guard only asks for evidence. Never write, resume a partial lint, or run a child to answer it.
  if (clean !== undefined) {
    if (sideUnchanged && table !== undefined && input.canons.every((canon) => canon.crossFileInputs !== null && (!canon.graphRules || canon.projectGraph !== null))) {
      for (const [file, record] of validEslint) {
        if (record.findings.length === 0 && typeof dataOf(record)['reads'] === 'string') clean.set(file, record.hash);
      }
    }
    return;
  }

  /** The import graph of every source the side's program can hold: a declaration of globals speaks to the linted files, whether it is linted or not. */
  const programFiles = [...new Set([...scope, ...generated, ...trackedHere.filter((file) => /\.[cm]?tsx?$/u.test(file))])];
  // an import nobody touched resolves elsewhere under other settings, another manifest or another set of files
  const graphOf = (recorded: ImportGraph | null): GraphBuild => {
    const built = buildImportGraph(graphHost(input.typescript(), sideRoot, (file) => hashOf(file) ?? null, installsOf), programFiles, recorded, { pathsChanged: metaData['paths'] !== pathsDigest || movedFolders.length > 0 });
    const names = new Set([...knownPackages, ...[...built.graph.values()].flatMap((node) => node.packages ?? [])]);
    if ([...names].some((name) => !types.has(name))) { types = typesOf(names); changedPackages = packagesMoved(); }
    reads = readsOf(built.graph, types);
    bodies = readsOf(built.graph, types, 'content');
    return built;
  };

  // a source is read once a run, whoever asks what it says
  const texts = new Map<string, string>();
  const textOf = (file: string): string => { let text = texts.get(file); if (text === undefined) { text = readText(abs(file)) ?? ''; texts.set(file, text); } return text; };
  const noteDigests = new Map<string, string>();
  let everySource: string | undefined;
  const said = (file: string): string => `${file}\0${hashOf(file) ?? 'absent'}\0${reads.get(file) ?? 'absent'}`;
  const renamed = new Map<string, boolean>();
  /** What the sources a query names say now: the set of them and what each holds, so one added, removed or edited moves it and no other source does. */
  const matchesSay = (entry: string): string => {
    const query = queryOf(entry);
    if (query === undefined) return `${entry}\0unread`;
    const patterns = query.paths.flatMap(expressions), universe = [...build?.graph.keys() ?? []];
    let held = universe.filter((file) => matchesAny(patterns, file));
    const { words } = query;
    if (words !== undefined && !words.some((word) => {
      let found = renamed.get(word);
      if (found === undefined) { const form = renames(word); found = universe.some((file) => textOf(file).includes(word) && form.test(textOf(file))); renamed.set(word, found); }
      return found;
    })) held = held.filter((file) => words.some((word) => textOf(file).includes(word)));
    return `${entry}\0${held.sort().map(said).join('\n')}`;
  };
  /**
   * What the files a rule was handed say now: the text of each and the types it reads through its own imports, for a rule that goes on from there lands elsewhere when one
   * of them leads elsewhere. `*` is every source of the program.
   */
  const digestOf = (files: readonly string[]): string => {
    const key = files.join('\n');
    let digest = noteDigests.get(key);
    if (digest === undefined) {
      const lines = files.map((file) => (file.startsWith(QUERY) ? matchesSay(file) : file === '*' ? `*\0${everySource ??= hashText([...build?.graph ?? []].map(([name, node]) => `${name}\0${node.hash}\0${reads.get(name) ?? ''}`).sort().join('\n'))}` : said(file)));
      digest = hashText(lines.join('\n')).slice(0, 16);
      noteDigests.set(key, digest);
    }
    return digest;
  };

  /** Why the files that are judged are judged: a cause and its files. */
  const causes = new Map<string, Set<string>>();
  const because = (cause: string, file: string): void => { const files = causes.get(cause) ?? new Set<string>(); files.add(file); causes.set(cause, files); };

  let reason = whole === null ? '' : `${whole}`;
  if (whole === null && !sideUnchanged) {
    // a plan only a changed side needs
    if (stamp !== undefined && tables.has(stamp) && validEslint.size < priorEslint.length) {
      recoverLintUnion(priorEslint, validEslint, hashOf, 'rules', (record) => stampIn(record) === stamp);
    }
    if (!styleMoved && lintDigest(input.styleRules) && validStyle.size < priorStyle.length) {
      recoverLintUnion(priorStyle, validStyle, hashOf, 'cross', (record) => inputsMoved(record, crossStyle.get(record.path))?.length === 0);
    }
    const undeclared = input.canons.find((canon) => canon.crossFileInputs === null);
    const styleUndeclared = input.styleCanon !== null && input.styleCanon.crossFileInputs === null;
    if (meta === undefined) whole = 'no recorded lint of this side';
    else if (validEslint.size > 0 && [...validEslint.values()].every((record) => owedOf(record) === null)) {
      whole = [...validEslint.values()].every((record) => stampIn(record) === undefined || !tables.has(stampIn(record) ?? '')) ? 'the records do not say which rules judged them' : 'the parser, the settings or the linter of the side changed';
    }
    else if (undeclared !== undefined) whole = `${undeclared.name} declares no crossFileInputs`;
    else if (input.canons.some((canon) => canon.graphRules && canon.projectGraph === null)) whole = `${input.canons.find((canon) => canon.graphRules)?.name ?? 'the canon'} exports no projectGraph`;
    if (whole === null) {
      try {
        const previous = new Map<string, ImportNode>();
        for (const record of ofStep(LINT_STEPS.imports)) {
          const data = dataOf(record);
          const imports = Array.isArray(data['imports']) ? (data['imports'] as JsonValue[]).filter((value): value is string => typeof value === 'string') : [];
          const kept = previous.get(record.path);
          const strings = (value: JsonValue | undefined): string[] | undefined => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : undefined);
          if (kept === undefined || record.hash === hashOf(record.path)) previous.set(record.path, { hash: record.hash, imports, declaresGlobals: data['globals'] === true, api: typeof data['api'] === 'string' ? data['api'] : undefined, open: typeof data['open'] === 'boolean' ? data['open'] : undefined, refs: strings(data['refs']), packages: strings(data['taken']), hidden: strings(data['hidden']), inside: insideIn(data['inside']), named: strings(data['named']) });
        }
        const recordedGraph: ImportGraph | null = previous.size === 0 ? null : previous;
        build = graphOf(recordedGraph);
        const dirty = dirtySetOf(recordedGraph, build.graph, changedPackages);
        // the program holds what lies beside the side and is imported too
        besideMoved = [...dirty.changed].some((file) => file.startsWith('../'));
        if (dirty.wholeSide !== null) whole = dirty.wholeSide;
        else {
          dirtyEslint = new Set([...dirty.dirty].filter((file) => scopeSet.has(file)));
          const raised = [...new Set([...changedPackages].map((name) => name.split(NAME, 1)[0] as string))].sort().join(', ');
          for (const file of dirtyEslint) because(dirty.changed.has(file) ? 'edited or new' : raised === '' ? 'the types of an import moved' : `the types of an import moved (${raised})`, file);
        }
      } catch (error) {
        whole = `the import graph of the side cannot be built: ${String((error as Error | undefined)?.message ?? error).split('\n')[0]}`;
      }
    }
    if (whole === null) {
      for (const file of scope) {
        const valid = validEslint.get(file);
        // judged beside other imports than the tree holds: every typed rule may say something else
        if (valid === undefined || under(file, movedFolders) || dataOf(valid)['reads'] !== reads.get(file)) {
          if (!dirtyEslint.has(file)) because(valid === undefined ? 'edited or new' : under(file, movedFolders) ? 'a manifest or a compiler setting moved' : 'the types of an import moved', file);
          dirtyEslint.add(file);
        }
        else if (table === undefined ? inputsMoved(valid, crossEslint.get(file))?.length !== 0 : inputsMoved(valid, crossEslint.get(file)) === null) { because('a declared input moved', file); dirtyEslint.add(file); }
        else {
          const owed = owedOf(valid);
          // a file no parser could read has no verdict of any rule
          if (owed === null || ((owed.moved.length > 0 || inputsMoved(valid, crossEslint.get(file))?.length !== 0) && valid.findings.some((finding) => finding.rule === 'eslint-error'))) { because('its record does not hold a verdict of these rules', file); dirtyEslint.add(file); }
        }
      }
      try {
        snapshot = mergedSnapshot(sideRoot, input.canons);
        if (snapshot === null) whole = 'a canon exports no projectGraph';
        else {
          const recorded = new Map(ofStep(LINT_STEPS.graph).filter((record) => record.hash === hashOf(record.path)).map((record) => [record.path, canonicalJson(record.findings)]));
          const files = new Set([...scope.filter((file) => validEslint.has(file)), ...recorded.keys()]);
          for (const file of files) {
            if (!scopeSet.has(file)) continue;
            const now = canonicalJson(graphRecordFindings(side, file, snapshot[file] ?? []));
            // A changed snapshot may affect more than one reporter. An unchanged snapshot
            // lets the narrower rule pass below judge only the reporters with work.
            if ((recorded.get(file) ?? '[]') !== now) {
              if (!dirtyEslint.has(file)) because('the project graph says something else', file);
              dirtyEslint.add(file);
            }
          }
        }
      } catch (error) {
        whole = `the project graph of the side cannot be built: ${String((error as Error | undefined)?.message ?? error).split('\n')[0]}`;
      }
    }
    // stylelint
    const recordedStyles = new Set(priorStyle.map((record) => record.path));
    const styleChanged = [...recordedStyles].some((file) => !styleSet.has(file)) || stylesheets.some((file) => !recordedStyles.has(file));
    if (styleUndeclared) dirtyStyle = new Set(stylesheets);
    else if (styleChanged || styleMoved) dirtyStyle = new Set(stylesheets);
    else for (const file of stylesheets) {
      const valid = validStyle.get(file);
      if (valid === undefined || inputsMoved(valid, crossStyle.get(file))?.length !== 0) dirtyStyle.add(file);
    }
    reason = whole ?? `${dirtyEslint.size} of ${scope.length} source files and ${dirtyStyle.size} of ${stylesheets.length} stylesheets differ from the cache`;
  } else if (whole === null) reason = 'the side key is unchanged';
  if (whole !== null) { dirtyEslint = new Set(scope); dirtyStyle = new Set(stylesheets); }

  // ------------------------------------------------------------------ the files that owe some rules only
  const owing = new Map<string, string[]>();
  if (whole === null && !sideUnchanged && table !== undefined) {
    const graphRules = new Set(table.graph), programMoved = metas.length !== 1 || metaData['sources'] !== sourcesKey || besideMoved || changedPackages.size > 0;
    const reports = programScope(input.canons, textOf);
    const declaredInputs = input.canons.flatMap((canon) => canon.crossFileInputs ?? []);
    const byShortName = new Map<string, string[]>();
    for (const rule of Object.keys(table.rules)) for (const name of new Set([rule, rule.slice(rule.indexOf('/') + 1)])) byShortName.set(name, [...(byShortName.get(name) ?? []), rule]);
    for (const file of scope) {
      const valid = dirtyEslint.has(file) ? undefined : validEslint.get(file);
      if (valid === undefined) continue;
      const owed = owedOf(valid);
      const previous = tables.get(stampIn(valid) ?? '');
      const rules = new Set(owed?.moved.filter((rule) => {
        // Always refresh earlier findings, including ones outside the new scope.
        if (valid.findings.some((finding) => finding.rule === rule)) return true;
        if (valid.findings.some((finding) => finding.rule === NO_RULE) || INLINE_CONFIG.test(textOf(file))) return true;
        if (graphRules.has(rule)) {
          if (snapshot === null) return true;
          // An unfamiliar reporter name is not proof that a rule has no work.
          return (snapshot[file] ?? []).some((item) => item.rule === rule || !graphRules.has(item.rule));
        }
        if (table.program.includes(rule) && !reports(rule, file)) return false;
        const behavior = previous?.behavior?.[rule];
        return behavior === undefined || behavior !== table.behavior?.[rule];
      }));
      for (const rule of rules) because(`rule ${rule} moved`, file);
      if (table.deep.length > 0 && dataOf(valid)['bodies'] !== bodies.get(file)) { because('code behind an import moved', file); for (const rule of table.deep) rules.add(rule); }
      if (table.noted.length > 0) {
        const notes = notesOf(valid);
        for (const rule of notes === undefined ? table.noted : notes.flatMap((group) => (group.digest === digestOf(group.files) ? [] : group.rules))) if (table.noted.includes(rule)) { because('code a rule read elsewhere moved', file); rules.add(rule); }
      }
      for (const [kind, folders] of Object.entries(undeclaredMoved) as [keyof typeof undeclaredMoved, string[]][]) {
        if (table[kind].length > 0 && under(file, folders)) { because(kind === 'declaration' ? 'the declaration of the app moved' : 'a manifest moved', file); for (const rule of table[kind]) rules.add(rule); }
      }
      if (programMoved) for (const rule of table.program) if (reports(rule, file)) { because('a source moved that a rule over all sources reads', file); rules.add(rule); }
      // a moved input judges the rules that declare it again; one that no rule of the config answers to judges the file whole
      let whole = false;
      for (const name of inputsMoved(valid, crossEslint.get(file)) ?? []) {
        const owners = byShortName.get(name) ?? [];
        // Read the source only after a declared input moves. A missing source or a second, broader declaration keeps the check.
        const declared = declaredInputs.filter((input) => input.rule === name);
        if (owners.length === 1 && declared.length === 1 && declared[0]?.kind === 'content' && declared[0].mentions?.length) {
          const source = readText(abs(file));
          if (source !== null && !declared[0].mentions.some((word) => source.includes(word))) continue;
        }
        because('a declared input moved', file);
        // A retired declaration cannot invalidate surviving rules. Its findings are
        // removed by restamped. A key still present with no owner remains ambiguous.
        if (owners.length === 0 && crossEslint.get(file)?.[name] === undefined &&
          owed?.removed.some((rule) => rule === name || rule.slice(rule.indexOf('/') + 1) === name)) continue;
        if (owners.length === 0 || owners.some((rule) => graphRules.has(rule))) whole = true;
        for (const rule of owners) rules.add(rule);
      }
      // a comment that switches rules on or off is itself judged (unused, without effect) by what the other rules say, under no rule's name
      if (!whole && (rules.size > 0 || (owed?.removed.length ?? 0) > 0)) whole = valid.findings.some((finding) => finding.rule === NO_RULE) || INLINE_CONFIG.test(textOf(file));
      if (whole) dirtyEslint.add(file);
      else if (rules.size > 0) owing.set(file, [...rules].sort());
    }
    if (owing.size > 0) reason += `; ${String(new Set([...owing.values()].flat()).size)} rules judged again on ${String(owing.size)} more files`;
  }
  if (whole === null && causes.size > 0) {
    const most = [...causes].sort(([a, first], [b, second]) => second.size - first.size || (a < b ? -1 : 1)), shown = most.slice(0, CAUSES_SHOWN);
    reason += ` (${shown.map(([cause, files]) => `${cause}: ${String(files.size)}`).join('; ')}${most.length > shown.length ? `; ${String(most.length - shown.length)} more causes` : ''})`;
  }
  // said only when the packages were read again: what could not be told apart is judged by more than it takes
  if (whole === null && declared !== undefined && changedPackages.size > 0 && declared.followed.whole.length > 0) {
    const { names, whole: unfollowed } = declared.followed, modules = [...new Set(unfollowed.map((name) => name.split(NAME, 1)[0] as string))].sort();
    reason += `; ${String(unfollowed.length)} of ${String(names)} names taken from packages stand by the whole module: ${modules.slice(0, CAUSES_SHOWN).join(', ')}${modules.length > CAUSES_SHOWN ? ` and ${String(modules.length - CAUSES_SHOWN)} more` : ''}`;
  }
  const untypedRules = new Set(table?.untyped), notedRules = new Set(table?.noted);
  // Asked what the records answer for this tree: the results the gate would reuse, and no other. Nothing is linted, resumed or written.
  if (held !== undefined) {
    const severity = canonSeverity(input.canons);
    for (const file of whole === null ? scope : []) {
      const record = dirtyEslint.has(file) || owing.has(file) ? undefined : validEslint.get(file);
      if (record !== undefined) held.set(file, toEslint(sideRoot, file, restamped(side, file, record, stamp, new Set(owedOf(record)?.removed ?? []), crossEslint.get(file), undefined, notedRules), severity));
    }
    progress.end();
    return;
  }
  /** The files among `files` that owe some rules only, one group per set of rules. */
  const groupsOf = (files: readonly string[]): RuleGroup[] => {
    const groups = new Map<string, { rules: string[]; files: string[] }>();
    for (const file of files) {
      const rules = owing.get(file);
      if (rules === undefined) continue;
      const key = rules.join('\n'), group = groups.get(key) ?? { rules, files: [] };
      group.files.push(file);
      groups.set(key, group);
    }
    return [...groups.values()].map((group) => ({ ...group, untyped: group.rules.every((rule) => untypedRules.has(rule)) }));
  };

  // ------------------------------------------------------------------ the run
  const eslintList = [...dirtyEslint, ...owing.keys()].sort();
  const styleList = [...dirtyStyle].sort();
  let handedGraph: Readonly<Record<string, GraphSnapshot>> | undefined;
  const freshEslint = new Map<string, EslintResult>();
  const freshStyle = new Map<string, StylelintResult>();
  const rootOf = (file: string): string => path.relative(sideRoot, file).replace(/\\/g, '/');
  let resumed = 0;
  if (eslintList.length > 0) {
    // What an interrupted run of this very tree already judged is not judged again: its results were journaled under the digest of every input of the side (the
    // side key, the cross-file inputs, the installed packages, the base), which is equal exactly when the tree is the same, so each is the result a run gives now.
    const context = combineHashes({
      side: sideKey, paths: pathsDigest, git: input.gitToken ?? '', packages: installsKey, configs: hashText(canonicalJson({ resolution, compilers, dependencies, scripts, declaration })),
      cross: combineHashes(Object.fromEntries([...crossEslint].map(([file, digest]) => [file, canonicalJson(digest)]))),
      // a line holds the verdict of the rules its file was asked for: another table, or another set of rules for a file, is another run
      ...(stamp === undefined ? {} : { rules: stamp, owing: hashText([...owing].map(([file, rules]) => `${file}\0${rules.join()}`).sort().join('\n')) }),
    });
    const wanted = new Set(eslintList);
    if (input.full === null) {
      for (const line of session.journaled?.(folder, context) ?? []) {
        const result = journaledResult(line, sideRoot, input.relativize);
        const file = result === undefined ? undefined : posix(rootOf(result.filePath));
        if (result !== undefined && file !== undefined && wanted.has(file)) freshEslint.set(file, result);
      }
      resumed = freshEslint.size;
    }
    const remaining = eslintList.filter((file) => !freshEslint.has(file));
    const sink = session.journal?.(folder, 'raw', context);
    sink?.open();
    // Each parallel ESLint chunk appends to a file of its own (one writer each); every file carries the same header, so the next run reads them all.
    const partSink = (index: number): string => {
      const own = index === 0 ? sink : session.journal?.(folder, 'raw', context, index);
      own?.open();
      return own?.file ?? sink?.file ?? '';
    };
    if (remaining.length > 0) {
      const run = await input.eslint(whole !== null && resumed === 0 && sink === undefined ? null : remaining, sink === undefined ? undefined : { file: sink.file, part: (index) => partSink(index) }, { only: groupsOf(remaining), graph: snapshot === null });
      errors.push(...run.errors);
      handedGraph = run.graph;
      for (const result of run.results) freshEslint.set(posix(rootOf(result.filePath)), result);
    }
    // a message without a rule on a file that was asked for some rules only: the file could not be judged as the record says, so it is judged whole
    const unread = [...freshEslint].filter(([file, result]) => owing.has(file) && result.messages.some((message) => message.ruleId === null)).map(([file]) => file).sort();
    if (unread.length > 0) {
      for (const file of unread) owing.delete(file);
      const run = await input.eslint(unread, undefined, { only: [], graph: false });
      errors.push(...run.errors);
      for (const result of run.results) freshEslint.set(posix(rootOf(result.filePath)), result);
    }
    if (resumed > 0) reason += `; ${String(resumed)} of them already judged by an interrupted run`;
  }
  if (input.stylelint !== null && styleList.length > 0) {
    const run = await input.stylelint(whole !== null ? null : styleList);
    errors.push(...run.errors);
    for (const result of run.results) freshStyle.set(posix(rootOf(result.source)), result);
  }

  // ------------------------------------------------------------------ the answer
  const eslintResults: EslintResult[] = [];
  const styleResults: StylelintResult[] = [];
  const current: Finding[] = [];
  const eslintRecords: CacheRecord[] = [];
  const styleRecords: CacheRecord[] = [];
  const planHash = (file: string): string => hashOf(file) ?? 'absent';
  const severityOf = canonSeverity(input.canons);
  for (const file of scope) {
    const fresh = freshEslint.get(file);
    const owed = owing.get(file);
    const reuse = fresh === undefined || owed !== undefined ? validEslint.get(file) : undefined;
    if (fresh !== undefined && owed === undefined) {
      eslintResults.push(fresh);
      const converted = fromEslint(side, file, fresh);
      current.push(...converted.findings);
      const cross = crossEslint.get(file);
      eslintRecords.push({ path: file, step: LINT_STEPS.eslint, hash: planHash(file), findings: converted.findings, data: { ends: converted.ends, ...crossData(cross), ...(stamp === undefined ? {} : { rules: stamp }), ...notesData(notedRules.size === 0 ? undefined : notesFrom(fresh, [], new Set(), notedRules)) } });
    } else if (reuse !== undefined && (owed === undefined || fresh !== undefined)) {
      const record = restamped(side, file, reuse, stamp, new Set([...(owed ?? []), ...(owedOf(reuse)?.removed ?? [])]), crossEslint.get(file), fresh, notedRules);
      eslintResults.push(toEslint(sideRoot, file, record, severityOf));
      current.push(...record.findings);
      eslintRecords.push(record);
    }
  }
  for (const file of stylesheets) {
    const fresh = freshStyle.get(file);
    const reuse = fresh === undefined ? validStyle.get(file) : undefined;
    if (fresh !== undefined) {
      styleResults.push(fresh);
      const converted = fromStylelint(side, file, fresh);
      current.push(...converted.findings);
      const cross = crossStyle.get(file);
      styleRecords.push({ path: file, step: LINT_STEPS.stylelint, hash: planHash(file), findings: converted.findings, data: { ends: converted.ends, ...crossData(cross) } });
    } else if (reuse !== undefined) {
      styleResults.push(toStylelint(sideRoot, file, reuse));
      current.push(...reuse.findings);
      styleRecords.push(reuse);
    }
  }
  const checked = freshEslint.size + freshStyle.size;
  const units = scope.length + stylesheets.length;
  const reused = Math.max(0, units - checked);
  progress.tick(units, reused, checked);
  progress.end();

  // ------------------------------------------------------------------ the records
  let written = false;
  const complete = errors.length === 0 && input.write && !sideUnchanged;
  if (complete) {
    // A file edited while the run read it gets no record of any step, and the others keep theirs: their hashes are those of the tree the run
    // planned from, so the edited file is then added (no recorded graph entry) and its dependents are judged again, whatever they read of it.
    const moved = new Set([...freshEslint.keys(), ...freshStyle.keys()].filter((file) => hashFile(abs(file)) !== hashOf(file)));
    const records: CacheRecord[] = [...eslintRecords, ...styleRecords].filter((record) => !moved.has(record.path));
    // without an import graph or a project graph the next run lints the side whole; the results themselves are still stored
    try {
      build ??= graphOf(null);
      for (const [at, record] of records.entries()) {
        const read = record.step === LINT_STEPS.eslint ? reads.get(record.path) : undefined;
        if (read !== undefined) records[at] = { ...record, data: { ...dataOf(record), reads: read, bodies: bodies.get(record.path) ?? '', ...notesData(notesOf(record)?.map(({ rules, files }) => ({ rules, files, digest: digestOf(files) }))) } };
      }
      for (const [file, node] of build.graph) {
        if (!moved.has(file)) records.push({ path: file, step: LINT_STEPS.imports, hash: node.hash, findings: [], data: { globals: node.declaresGlobals, imports: node.imports, ...(node.api === undefined ? {} : { api: node.api }), open: node.open !== false, ...(node.refs === undefined ? {} : { refs: node.refs }), ...(node.packages === undefined ? {} : { taken: node.packages }), ...((node.hidden ?? []).length === 0 ? {} : { hidden: node.hidden as string[] }), ...(node.inside === undefined ? {} : { inside: { open: node.inside.open, ...(node.inside.api === undefined ? {} : { api: node.inside.api }), ...(node.inside.refs === undefined ? {} : { refs: node.inside.refs }) } }), ...((node.named ?? []).length === 0 ? {} : { named: node.named as string[] }) } });
      }
      snapshot ??= mergedSnapshot(sideRoot, input.canons, handedGraph);
      for (const [file, findings] of Object.entries(snapshot ?? {})) {
        if (scopeSet.has(file) && !moved.has(file) && findings.length > 0) records.push({ path: file, step: LINT_STEPS.graph, hash: planHash(file), findings: graphRecordFindings(side, file, findings) });
      }
    } catch {
      records.splice(0, records.length, ...records.filter((record) => record.step === LINT_STEPS.eslint || record.step === LINT_STEPS.stylelint));
    }
    const packagesOf = (record: CacheRecord): string[] => {
      const listed = dataOf(record)['taken'];
      return Array.isArray(listed) ? listed.filter((entry): entry is string => typeof entry === 'string') : [];
    };
    const imported = [AMBIENT, ...new Set(records.filter((record) => record.step === LINT_STEPS.imports).flatMap(packagesOf))].sort();
    records.push({ path: SIDE_RECORD, step: LINT_STEPS.meta, hash: sideKey, findings: [], data: { files: scope.length, paths: pathsDigest, stylesheets: stylesheets.length, installs: installsKey, packages: Object.fromEntries(imported.flatMap((name) => (types.has(name) ? [[name, types.get(name) as string]] : []))), ...(table === undefined ? {} : { sources: sourcesKey, manifests: resolution, compilers, dependencies, scripts, declaration }), ...(input.styleRules === undefined ? {} : { style: input.styleRules }) } });
    if (table !== undefined && stamp !== undefined) records.push({ path: `${TABLE_FOLDER}${stamp}`, step: LINT_STEPS.rules, hash: stamp, findings: [], data: table as unknown as JsonValue });
    session.replace(folder, records);
    written = true;
  }

  const currentKeys = new Set(current.map(keyOf));
  let knownFindings = 0;
  for (const key of currentKeys) if (previousFindings.has(key)) knownFindings += 1;
  const stats: LintSideStats = {
    mode: whole !== null || input.full !== null ? 'full' : 'diff',
    reason,
    checked,
    reused,
    newFindings: currentKeys.size - knownFindings,
    knownFindings,
    fixedFindings: [...previousFindings].filter((key) => !currentKeys.has(key)).length,
    written,
  };
  return { eslint: eslintResults, stylelint: styleResults, errors, stats };
}

/** The family line of a run over several sides: one report for the family, the sides' counts added and their reasons joined. */
export function lintFamilyReport(sides: readonly { side: string; stats: LintSideStats }[]): FamilyReport {
  const sum = (pick: (stats: LintSideStats) => number): number => sides.reduce((total, entry) => total + pick(entry.stats), 0);
  return {
    family: 'lint',
    mode: sides.length > 0 && sides.every((entry) => entry.stats.mode === 'full') ? 'full' : 'diff',
    reason: sides.map((entry) => `${entry.side}: ${entry.stats.reason}`).join('; '),
    checked: sum((stats) => stats.checked),
    reused: sum((stats) => stats.reused),
    newFindings: sum((stats) => stats.newFindings),
    knownFindings: sum((stats) => stats.knownFindings),
    fixedFindings: sum((stats) => stats.fixedFindings),
  };
}
