// loosening-state.mts - the state-based loosening check: does the tree, as it stands, hold a gate weaker than the canon says? (`bypass-marker`.)
// The history of the tree is never read: a deleted file, a re-pointed row or reworded text
// cannot be a loosening, and a loosening that stands cannot be hidden by when it was written. The check is red on
//   bypass          an inline disable, a type-check escape, a Sonar or coverage ignore, a skipped or focused test, a failure swallowed in a script,
//                   a hook or a workflow, a warning budget, a pass-with-no-tests flag, a hook skipped (scripts/lib/bypass-markers.mjs);
//   list-extra      an entry of an ignore or exclude list (codecov, sonar, jest, eslint, stylelint, tsconfig, a *ignore file) that the canon does not
//                   derive and the design-truths manifest does not allow FOR THAT FILE;
//   threshold       a coverage target or jest threshold below the canon's per-file floor (knowledge/sonar-gate.yaml), a threshold
//                   above 0, a gate limit looser than the manifest's;
//   setting         a switch that relaxes a gate (`require_ci_to_pass: false`, `informational: true`, `passWithNoTests`, `requireCi: false`) that the
//                   manifest does not allow;
//   rule-off        an ESLint or stylelint rule turned off or down in a config;
//   strictness      a tsconfig strictness option turned off, or skipLibCheck (and the like) turned on outside the file the manifest allows;
//   budget          a numeric budget of the slot manifests raised, lowered or gone against the manifest's pins; budget-override: an app or example
//                   config (hfs.json, an ESLint config) that states a budget itself; scope-override: a jest config that narrows what runs;
//   exception-file  an allowlist, approval, waiver, suppression or baseline file that the manifest does not list, or one with more entries than it allows;
//   pin             a pinned file (the manifest, the fixtures of this checker, the vendored YAML) whose digest differs from its pin;
//   fixture-misuse  code other than a package spec that imports the fixtures of this checker.
// Every legitimate exception lives in knowledge/hfs/design-truths.yaml, each citing the rule it rests on (`cite: {rule: <rule>}`). The manifest,
// the fixtures and the vendored copy are pinned by digest in knowledge/hfs/design-truths.pins.yaml: an edit is red until the same commit records its
// new digest there, so it shows in review. The library reads nothing of the tree itself: the caller hands the tracked files, a reader, the canon's derivations and the pins.
import { bypassFileKind, bypassesIn } from './bypass-markers.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { skillRoot } from '../../engine/runtime-root.mjs';
import { parseYamlCached } from './yaml-cached.mjs';
import { LIST, configKindOf, configRecords, coreOf, exceptionEntries, holdsExceptions, isAnyDepth, isExceptionFile, maybeTsconfig } from './loosening-config.mjs';
import type { ConfigKind, ListRecord, NumberRecord, SettingRecord } from './loosening-config.mjs';
import { braceVariants, globExpression } from './glob.mjs';
import { byCodeUnit, list as asArray } from './list.mjs';
import { budgetRecords } from './loosening-budgets.mjs';
import type { BudgetPin } from './loosening-budgets.mjs';
import { manifestDigest as truthsDigest } from './grammar-vendor-parity.mjs';
import { coverageBar } from '../gates/sonar-gate.mjs';

export { truthsDigest };

/** The `pins` map of a parsed design-truths.pins.yaml: { runtime-relative path: sha256 }. */
export const readTruthsPins = (doc: TruthsDocument): Record<string, string> => {
  const pins: Record<string, string> = {};
  const raw: unknown = doc?.pins;
  if (raw !== null && typeof raw === 'object') for (const [file, digest] of Object.entries(raw)) if (typeof digest === 'string') pins[file] = digest;
  return pins;
};

// reason: the design-truths manifest is YAML parsed from disk, and every reader below is the validation of its shape.
type TruthsDocument = any;

/** The manifest as the sets the check reads. */
export interface TruthsRead {
  problems: string[];
  ids: unknown[];
  fixtureFiles: string[];
  vendored: Set<string>;
  groups: { cores: Set<string>; anyDepth: boolean }[];
  literal: { list: string; files: string[]; entries: string[] }[];
  derivations: Set<unknown>;
  settings: { key: string; value: string }[];
  options: { key: string; value: string; files: string[] }[];
  exceptionFiles: Map<string, number>;
  limits: TruthsDocument;
  budgets: (BudgetPin & { file?: string; cite?: unknown })[];
}
/** What the canon derives for a list of a file, allowed only when the manifest names `by`. */
export interface Canon {
  derive?: (file: string, list: string) => { by: string; items: readonly string[] } | null;
  /** The lowest coverage number the canon renders anywhere (the per-file floor); a target or a jest threshold below it is a loosening. Read from the gate when absent. */
  coverageFloor?: number;
}
/** One loosening of the tree. */
export interface LooseningFinding { id: string; kind: string; file: string; line: number; detail: string }

const TRUTHS_SCHEMA = 'starci/design-truths';
const MANIFEST = 'knowledge/hfs/design-truths.yaml';

const LISTS = new Set<string>(Object.values(LIST));
const RELAXING: Readonly<Record<string, string>> = Object.freeze({ require_ci_to_pass: 'false', informational: 'true', passWithNoTests: 'true', requireCi: 'false', if_ci_failed: 'success', status: 'off', 'sonar.qualitygate.wait': 'false', 'yaml-alias': 'true' });

/** What a citation names: a finding code of hfs in kebab-case (`bypass-marker` is HFS_BYPASS_MARKER) or the file of a truth (contexts/code/be.md). */
let worded: Set<string> | undefined;
const isCode = (code: string): boolean => (worded ??= new Set(Object.keys(parseYamlCached(fs.readFileSync(path.join(skillRoot, 'modules/core/failure-codes.yaml'), 'utf8')) as Record<string, unknown>))).has(code);
const codeOf = (name: string): string => name.toUpperCase().replaceAll('-', '_');
const namesRule = (name: string): boolean => /^contexts(?:\/[a-z0-9][a-z0-9.-]*)+\.yaml$/.test(name) || [codeOf(name), `HFS_${codeOf(name)}`].some(isCode);
/** True for the one citation form, `cite: {rule: <rule>}`, and nothing beside the rule. */
const citesRule = (cite: TruthsDocument): boolean => cite !== null && typeof cite === 'object' && Object.keys(cite).length === 1 && typeof cite.rule === 'string' && namesRule(cite.rule);
/** The file globs an allowance names: one string or a list of them. */
function globsOf(value: unknown): string[] {
  const globs: string[] = [];
  for (const glob of [value].flat()) if (typeof glob === 'string') globs.push(glob);
  return globs;
}
const matchesFile = (globs: readonly string[], file: string): boolean => globs.some((glob) => braceVariants(glob).some((variant) => globExpression(variant).test(file)));

function readListAllow(truth: TruthsDocument, allow: TruthsDocument, out: TruthsRead): void {
  if (!LISTS.has(allow.list)) out.problems.push(`truth ${truth.id}: unknown list ${allow.list}`);
  if (allow.derivedBy !== undefined) out.derivations.add(allow.derivedBy);
  const entries = asArray<string>(allow.entries);
  if (entries.length > 0 && globsOf(allow.file).length === 0) out.problems.push(`truth ${truth.id}: an allowance of list entries names the file it holds for`);
  if (entries.length > 0) out.literal.push({ list: allow.list, files: globsOf(allow.file), entries });
}

function readAllow(truth: TruthsDocument, allow: TruthsDocument, out: TruthsRead): void {
  if (allow.list !== undefined) readListAllow(truth, allow, out);
  else if (allow.setting !== undefined) out.settings.push({ key: allow.setting, value: String(allow.value) });
  else if (allow.compilerOption !== undefined) out.options.push({ key: allow.compilerOption, value: String(allow.value), files: asArray<string>(allow.files) });
  else if (allow.exceptionFile !== undefined) out.exceptionFiles.set(allow.exceptionFile, Number(allow.maxEntries ?? 0));
  else out.problems.push(`truth ${truth.id}: an allow names no list, setting, compilerOption or exceptionFile`);
}

/**
 * The manifest `doc` as the sets the check reads, plus `problems`: the shapes a malformed manifest breaks (a truth, a group, a budget pin or the gate
 * limits without an id, a cite of the one rule it rests on (cite: {rule: <rule id>}), a sentence or an allowance is a problem, so an exception can never be anonymous).
 */
export function readTruths(doc: TruthsDocument): TruthsRead {
  const out: TruthsRead = {
    problems: [], ids: [], fixtureFiles: asArray<string>(doc?.fixtureFiles), vendored: new Set(asArray<TruthsDocument>(doc?.vendored).map((entry) => entry.path)),
    groups: [], literal: [], derivations: new Set(), settings: [], options: [], exceptionFiles: new Map(), limits: doc?.gateLimits ?? null,
    budgets: asArray<BudgetPin & { file?: string; cite?: unknown }>(doc?.budgets),
  };
  if (doc?.schema !== TRUTHS_SCHEMA) out.problems.push(`schema must be ${TRUTHS_SCHEMA}`);
  if (out.limits && !citesRule(out.limits.cite)) out.problems.push('gateLimits: a cite of the one rule it rests on (cite: {rule: <rule id>}) is required');
  for (const group of asArray<TruthsDocument>(doc?.outsideTheGates)) {
    if (!group.id || !citesRule(group.cite)) out.problems.push(`outsideTheGates ${group.id ?? '?'}: id and a cite of the one rule it rests on (cite: {rule: <rule id>}) are required`);
    out.groups.push({ cores: new Set(asArray(group.entries).map((entry) => coreOf(entry))), anyDepth: group.anyDepth === true });
  }
  for (const pin of out.budgets) if (!pin.file || !citesRule(pin.cite)) out.problems.push(`budgets ${pin.file ?? '?'}: file and a cite of the one rule it rests on (cite: {rule: <rule id>}) are required`);
  for (const truth of asArray<TruthsDocument>(doc?.truths)) {
    if (!truth.id || !citesRule(truth.cite) || !truth.says || asArray(truth.allows).length === 0) out.problems.push(`truth ${truth.id ?? '?'}: id, a cite of the one rule it rests on (cite: {rule: <rule id>}), says and allows are required`);
    out.ids.push(truth.id);
    for (const allow of asArray<TruthsDocument>(truth.allows)) readAllow(truth, allow, out);
  }
  return out;
}

/** Whether the tree check reads `file`: every tracked file, but the fixtures of this checker (pinned by digest) and the vendored dependency copy (pinned too). */
export const inScope = (file: string, truths: TruthsRead): boolean => !truths.vendored.has(file) && !truths.fixtureFiles.includes(file);

/** Whether any reading of the check applies to `file`: only those files are read at all. */
const extensionless = (file: string): boolean => !file.slice(file.lastIndexOf('/') + 1).includes('.');
/** Whether the gate configuration check needs the file's text under these limits and budgets. */
export const isJudged = (file: string, truths: TruthsRead): boolean => Boolean(bypassFileKind(file) || configKindOf(file) || maybeTsconfig(file) || extensionless(file) || isExceptionFile(file) || truths.limits?.file === file
  || truths.budgets.some((pin) => pin.file === file));

const finding = (kind: string, file: string, line: number, detail: string): LooseningFinding => ({ id: `${kind}:${file}:${detail}`, kind, file, line, detail });

/** Whether the manifest lists `item` of `list` for `file`: a jest pattern by its exact text, any other entry by its path core. */
function listedFor(truths: TruthsRead, file: string, list: string, item: string): boolean {
  return truths.literal.some((allow) => allow.list === list && matchesFile(allow.files, file)
    && allow.entries.some((entry) => (list === LIST.jest ? entry === item : coreOf(entry) === coreOf(item) && isAnyDepth(entry) === isAnyDepth(item))));
}

/** Whether `item` names only what no gate reads (build output, generated records, sealed custody), rooted unless its group is the same at any depth. */
const outsideTheGates = (truths: TruthsRead, item: string, list: string): boolean => list !== LIST.jest && list !== LIST.issues && truths.groups.some((group) => group.cores.has(coreOf(item)) && (group.anyDepth || !isAnyDepth(item)));

function listFindings(file: string, records: readonly ListRecord[], truths: TruthsRead, canon: Canon): LooseningFinding[] {
  const derived = new Map<string, Set<string>>();
  const derivedFor = (list: string): Set<string> => {
    if (!derived.has(list)) {
      const from = canon.derive?.(file, list) ?? null;
      derived.set(list, from && truths.derivations.has(from.by) ? new Set(from.items.map((item) => (list === LIST.jest ? item : coreOf(item)))) : new Set());
    }
    return derived.get(list) as Set<string>;
  };
  const allowed = (entry: ListRecord): boolean => derivedFor(entry.list).has(entry.list === LIST.jest ? entry.item : coreOf(entry.item)) || outsideTheGates(truths, entry.item, entry.list) || listedFor(truths, file, entry.list, entry.item);
  return records.filter((entry) => !allowed(entry)).map((entry) => finding('list-extra', file, entry.line, `${entry.key}: ${entry.item}`));
}

function numberFindings(file: string, numbers: readonly NumberRecord[], floor: number): LooseningFinding[] {
  return numbers.flatMap((entry) => {
    const loose = entry.key === 'threshold' ? entry.value > 0 : entry.value < floor;
    return loose ? [finding('threshold', file, entry.line, `${entry.key} ${entry.value}`)] : [];
  });
}

const normalised = (value: unknown): string => ({ yes: 'true', on: 'true', no: 'false', off: 'off' }[String(value).toLowerCase()] ?? String(value).toLowerCase());

function settingFindings(file: string, settings: readonly SettingRecord[], truths: TruthsRead): LooseningFinding[] {
  return settings.map((entry) => ({ ...entry, value: normalised(entry.value) }))
    .filter((entry) => entry.value === RELAXING[entry.key] || (entry.key === 'if_ci_failed' && entry.value !== 'error'))
    .filter((entry) => !truths.settings.some((allow) => allow.key === entry.key && allow.value === entry.value))
    .map((entry) => finding('setting', file, entry.line, `${entry.key}: ${entry.value}`));
}

/** A strictness record is a finding unless the manifest allows that option at that value in that very file (the canon base tsconfig for skipLibCheck). */
function strictnessFindings(file: string, strictness: readonly SettingRecord[], truths: TruthsRead): LooseningFinding[] {
  return strictness.filter((entry) => !truths.options.some((allow) => allow.key === entry.key && allow.value === entry.value && allow.files.includes(file)))
    .map((entry) => finding('strictness', file, entry.line, `${entry.key}: ${entry.value}`));
}

function configFindings(file: string, kind: ConfigKind, text: string, truths: TruthsRead, canon: Canon, withLists: boolean): LooseningFinding[] {
  const records = configRecords(kind, text, file);
  return [
    ...(withLists ? listFindings(file, records.lists, truths, canon) : []),
    ...numberFindings(file, records.numbers, canon.coverageFloor ?? coverageBar().file),
    ...settingFindings(file, records.settings, truths),
    ...records.rulesOff.map((entry) => finding('rule-off', file, entry.line, entry.rule)),
    ...strictnessFindings(file, records.strictness, truths),
    ...records.budgets.map((entry) => finding('budget-override', file, entry.line, `${entry.key}: a budget is the canon's, never stated by a config`)),
    ...records.scope.map((entry) => finding('scope-override', file, entry.line, `${entry.key}: the canon config states no scope of what runs`)),
  ];
}

/** The bound a table of the manifest sets for a key path: the entry of the longest dotted suffix of the path (`tiers.A.lines`, then `A.lines`, then `lines`). */
function boundOf(table: Record<string, number> | undefined, path: readonly string[]): number | undefined {
  for (let at = 0; at < path.length; at += 1) {
    const bound = table?.[path.slice(at).join('.')];
    if (bound !== undefined) return bound;
  }
  return undefined;
}

/**
 * The gate limits of the file the manifest names (the Sonar gate): a floor lowered or a ceiling raised against the manifest's numbers. A number is
 * known by its key path in the block YAML (the keys of the lines above it, by indentation), so one key name carries its own bound in each place
 * (the coverage tiers: `tiers.A.lines` 85, `tiers.C.lines` 60; `newCode.coverage.minPercent` 80, `overall.coverage.minPercent` 50).
 */
function limitFindings(file: string, text: string, limits: TruthsDocument): LooseningFinding[] {
  const found: LooseningFinding[] = [];
  const open: { indent: number; key: string }[] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const match = /^(\s*)(?:-\s+)?([A-Za-z]\w*)\s*:\s*(.*?)\s*(?:#.*)?$/.exec(raw);
    if (!match) return;
    const indent = (match[1] as string).length;
    while (open.length > 0 && (open.at(-1) as { indent: number }).indent >= indent) open.pop();
    const key = match[2] as string;
    const text = match[3] as string;
    if (text === '') {
      open.push({ indent, key });
      return;
    }
    if (!/^-?\d+(?:\.\d+)?$/.test(text)) return;
    const value = Number(text);
    const path = [...open.map((entry) => entry.key), key];
    const floor = boundOf(limits.floors, path);
    const ceiling = boundOf(limits.ceilings, path);
    if ((floor !== undefined && value < floor) || (ceiling !== undefined && value > ceiling)) found.push(finding('threshold', file, index + 1, `${path.join('.')} ${value}`));
  });
  return found;
}

function exceptionFileFindings(file: string, text: string, truths: TruthsRead): LooseningFinding[] {
  if (!truths.exceptionFiles.has(file)) return [finding('exception-file', file, 1, 'an exception, approval, allowlist or baseline file the design-truths manifest does not list')];
  const held = exceptionEntries(file, text);
  const allowed = truths.exceptionFiles.get(file) as number;
  return held > allowed ? [finding('exception-file', file, 1, `${held} entries, the manifest allows ${allowed}`)] : [];
}

const FIXTURE_IMPORT = /fixtures\/loosening\//;
const PACKAGE_SPEC = /^packages\/hfs\/(?:[\w-]+\/)+[\w.-]+\.spec\.mjs$/;

/** The findings of one file. */
function fileFindings(file: string, text: string, truths: TruthsRead, canon: Canon, withLists: boolean, withMarkers: boolean): LooseningFinding[] {
  const found = withMarkers ? bypassesIn(file, text).map((hit) => finding('bypass', file, hit.line, hit.label)) : [];
  const kind = configKindOf(file, text);
  if (kind) found.push(...configFindings(file, kind, text, truths, canon, withLists));
  if (isExceptionFile(file) && holdsExceptions(file, text)) found.push(...exceptionFileFindings(file, text, truths));
  if (truths.limits?.file === file) found.push(...limitFindings(file, text, truths.limits));
  for (const pin of truths.budgets.filter((entry) => entry.file === file)) found.push(...budgetRecords(text, pin).map((detail) => finding('budget', file, 1, detail)));
  if (bypassFileKind(file, text) === 'code' && !PACKAGE_SPEC.test(file) && FIXTURE_IMPORT.test(text)) found.push(finding('fixture-misuse', file, 1, 'only a spec of packages/hfs may import the fixtures of the loosening check'));
  return found;
}

/** The pinned files whose digest differs from the pin, and the declared fixtures and vendored copies the pins do not cover. */
function pinFindings(truths: TruthsRead, pins: Readonly<Record<string, string>>, read: (file: string) => string | null | undefined): LooseningFinding[] {
  const declared = [MANIFEST, ...truths.fixtureFiles, ...truths.vendored];
  const found = declared.filter((file) => !Object.hasOwn(pins, file)).map((file) => finding('pin', file, 1, 'no pin records this file: record its digest in knowledge/hfs/design-truths.pins.yaml'));
  for (const [file, digest] of Object.entries(pins)) {
    const text = read(file);
    if (typeof text !== 'string') found.push(finding('pin', file, 1, 'a pinned file is missing'));
    else if (truthsDigest(text) !== digest) found.push(finding('pin', file, 1, `its digest ${truthsDigest(text).slice(0, 12)} is not the pinned one (${String(digest).slice(0, 12)}): record the new digest in knowledge/hfs/design-truths.pins.yaml in the commit that changes the file`));
  }
  return found;
}

/**
 * Every loosening of the tree: [{id, kind, file, line, detail}] sorted, plus the manifest's own problems as `truths` findings.
 *   files   the tracked files (repository-relative, forward slashes);
 *   read    (file) -> text, or null when it cannot be read;
 *   truths  the manifest document (readTruths shapes it);
 *   canon   { derive(file, list) -> { by, items } | null }: what the canon derives for a list of a file, allowed only when the manifest names `by`;
 *   lists   false leaves the ignore and exclude lists out (the app gate: an app's rendered files are held to their render by the managed-file drift);
 *   markers false leaves the bypass markers out (the app gate: it asks for them itself, with the jobs the gate declaration idles);
 *   pins    { path: sha256 } of knowledge/hfs/design-truths.pins.yaml (readTruthsPins); undefined skips the pin check (the app gate).
 */
export function stateFindings({ files, read, truths: doc, canon = {}, lists = true, markers = true, pins }: {
  files: Iterable<string>;
  read: (file: string) => string | null | undefined;
  truths: TruthsDocument;
  canon?: Canon;
  lists?: boolean;
  markers?: boolean;
  pins?: Readonly<Record<string, string>> | undefined;
}): LooseningFinding[] {
  const truths = readTruths(doc);
  const found = truths.problems.map((problem) => finding('truths', MANIFEST, 1, problem));
  if (pins !== undefined) found.push(...pinFindings(truths, pins, read));
  for (const file of files) {
    if (!inScope(file, truths) || !isJudged(file, truths)) continue;
    const text = read(file);
    if (typeof text === 'string') found.push(...fileFindings(file, text, truths, canon, lists, markers));
  }
  return found.sort((a, b) => byCodeUnit(a.id, b.id) || a.line - b.line);
}

/** One finding as the self-check and the app gate print it. */
export const findingLine = (entry: LooseningFinding): string => `${entry.kind} ${entry.file}:${entry.line} ${entry.detail}`;
