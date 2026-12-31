// hfs-family.mts - the families that read the structure of the app: `--hfs` (slots, tree, pins, managed files against their templates, the content
// rules of the app pass, the architecture machine's check surface, the contract emit) and `--secrets` (plaintext secrets, sealed custody, untracked
// secret files, which the same pass finds). The cheap rules always run: they read untracked entries and git state the index does not hold. The
// costly whole-program parts are scoped steps: the architecture machine and the unused-symbol analysis per side, the contract emit on the back-end side, each keyed on the sources of its
// side and what its run read besides (recorded-reads.mts: the harness code it ran, the packages, the files outside the side), or on the harness version and the whole lockfile when that is not known.
import path from 'node:path';
import { runHeavyNode, type HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { judgedByItself } from './check-verdicts.mjs';
import { WIRE_GENERATED } from '../runtime/scripts/hfs/rules/frontend-tree.mjs';
import type { Unmade } from './prepare.mjs';
import { checkRepo, checkRepository, trackedFiles, type CheckFinding, type MachineFn, type MachineReport, type RepositoryResult } from '../runtime/scripts/hfs/check-structure.mjs';
import { withoutBootProof } from '../runtime/scripts/hfs/rules/boot-proof.mjs';
import { withUnusedSymbolMemo, type UnusedSymbolMemo } from '../runtime/scripts/hfs/rules/unused-symbol.mjs';
import { contractEmitFindingsAsync } from '../runtime/scripts/hfs/rules/contract.mjs';
import { loadSlotManifest, readRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';
import { emitContractsAsync } from '../emit/contracts.mjs';
import { summarize } from '../runtime/scripts/hfs/check-results.mjs';
import { managedFindings } from '../managed/managed.mjs';
import type { Presets } from '../managed/index.mjs';
import { withRuleMemo, withRulePulse } from '../runtime/scripts/hfs/rule-memo.mjs';
import { git } from './git.mjs';
import { combineHashes } from './hash.mjs';
import { RecordSet, hostData, portableData } from './records.mjs';
import { FILE_RULES_STEP, RULE_STEP_PREFIX, UNIT_STEP_PREFIX, createStructureMemo, declarationHash } from './structure-memo.mjs';
import { makeReport } from './report.mjs';
import { SECRETS_FOLDER, SECRET_CODES, safeSecretFinding, safeSecretRecords } from './secret-records.mjs';
import { withoutDelegated } from '../runtime/scripts/hfs/architecture/surface.mjs';
import { analyseSides, type SideAnalysis, type SideAnswers } from './side-analysis.mjs';
import { fileRuleJudge, judgeDigest } from './judge-digest.mjs';
import { keyOfRun, marksOfData, withRecording, type Covered } from './recorded-reads.mjs';
import { sideKey, type SideKey } from './side-key.mjs';
import type { CacheRecord, CheckSession, FamilyReport, Finding, JsonValue } from './types.mjs';
import { timed, type UnfollowedRun } from './unfollowed.mjs';

export const HFS_FOLDER = 'check/hfs';
export { SECRETS_FOLDER, SECRET_CODES };

/** What the structure pass answers. */
export interface PassResult {
  /** The whole-app check result of the pass (the shape `printCheck` reads), or the slot result when only secrets were asked for. */
  readonly result: RepositoryResult;
  readonly contracts: { status: string; reason?: string; apps?: unknown[] } | null;
  readonly machineReused: Record<string, boolean>;
  readonly report: FamilyReport | null;
  readonly secretsReport: FamilyReport | null;
  /** The whole-program parts not judged, by name: a side read what this run could not make and no record held. Empty otherwise. */
  readonly heavySkipped: readonly string[];
  /** The analyses this pass ran and nobody could follow: a change of any package judges them again. */
  readonly unfollowed: readonly UnfollowedRun[];
}

export interface PassInput {
  readonly repoRoot: string;
  readonly execute?: HeavyNodeRun | undefined;
  readonly harness?: { version?: string } | undefined;
  readonly presets?: Presets | undefined;
  readonly tracked?: readonly string[] | undefined;
  /** Which families the run selected: the pass runs whole for hfs, light (slots and rules, no machine) for secrets alone. */
  readonly hfs: boolean;
  readonly secrets: boolean;
  /** A seam for specs. */
  readonly machine?: MachineFn | undefined;
  /**
   * What the sides read and this run could not make (prepare.mts). The whole-program parts would judge an incomplete program, so each serves its record if that still holds and is
   * otherwise not judged; and that generated code is absent or stale is the finding of the generation alone.
   */
  readonly unmade?: Unmade | undefined;
}

/** What the judge half of the pass reads beside the analyses. `nativeLint` names what the blocking lint of this run reports itself. */
export type JudgeInput = PassInput & { readonly nativeLint?: ReadonlyMap<string, ReadonlySet<string>> | undefined; /** `rulesJudge`, where the caller told it already. */ readonly rules?: RulesJudge | undefined };

/** What judges in the content rules, as `rulesJudge` tells it. */
export interface RulesJudge { readonly judge: string; readonly fileJudges?: ReadonlyMap<string, string> }

/** Whether the pass computes a whole-program part that no record holds. */
const computesWhole = (input: PassInput): boolean => input.unmade === undefined;

/** The empty report of a machine that was not judged: on a side that reads what could not be made. */
const SKIPPED_MACHINE: MachineReport = { ok: true, files: 0, kinds: [], violations: [], errors: [] };

const compact = (finding: CheckFinding): Finding => ({
  path: finding.path ?? '.', line: finding.line ?? 0, column: finding.column ?? 0, rule: finding.code, message: String(finding.message ?? ''),
});

/** The findings of a pass as records grouped by path, one per path, sparse. */
function findingRecords(findings: readonly CheckFinding[], hashOf: (path: string) => string | undefined, step: string): CacheRecord[] {
  const byPath = new Map<string, Finding[]>();
  for (const finding of findings) byPath.set(finding.path ?? '.', [...(byPath.get(finding.path ?? '.') ?? []), compact(finding)]);
  return [...byPath].map(([file, list]) => ({ path: file, step, hash: hashOf(file) ?? 'absent', findings: list }));
}

/** The declared sides of the app, by name; none when hfs.json is not valid (the check reports that itself). */
const declaredSides = (repoRoot: string): ReadonlyMap<string, { readonly profile?: string | undefined }> => {
  try { return new Map(Object.entries(readRepoDeclaration(loadSlotManifest(), repoRoot).sides ?? {})); } catch { return new Map(); }
};

/** What the whole-program parts of the structure pass answered, for its rules to read: nothing of it is a verdict yet. */
export interface StructureAnalyses {
  readonly tracked: readonly string[];
  readonly records: RecordSet;
  /** The findings the records held before this run. */
  readonly previous: readonly Finding[];
  readonly keys: ReadonlyMap<string, SideKey>;
  readonly sides: ReturnType<typeof declaredSides>;
  readonly contracts: PassResult['contracts'];
  readonly contractFindings: readonly CheckFinding[];
  readonly answers: SideAnswers;
  /** The analyses a record answers, `<step> <side>`: everything their runs read was found unchanged. */
  readonly held: readonly string[];
  /** The parts computed and reused so far, and the ones left unjudged. */
  readonly checked: number;
  readonly reused: number;
  readonly skipped: readonly string[];
  /** The runs of this pass nobody could follow. */
  readonly unfollowed: readonly UnfollowedRun[];
}

/**
 * What of a side is staged against HEAD, while a file of it is staged in one form and lies on disk in another. The machine adds the staged text of a spec to the consumers it
 * reads from disk; that text is in the key of the side (`ls-files -s`), but a commit empties the list and leaves the index and the disk as they were. Alike on disk and in the
 * index, the staged text says nothing new.
 */
function halfStaged(root: string, side: string): string {
  if (git(root, ['diff', '--name-only', '-z', '--', `${side}/`]).stdout === '') return 'as on disk';
  return git(root, ['diff', '--cached', '--name-only', '-z', '--', `${side}/`]).stdout;
}

/** What the contract step answers. */
interface ContractAnswer { readonly findings: CheckFinding[]; readonly apps: unknown[] }

/** The parts of the step that read a whole side. */
type WholePart = SideAnalysis['step'] | 'contract-emit';

/** The tracked files `of` picks, by path and content. */
const contentOf = (session: CheckSession, of: (file: string) => boolean): string => combineHashes(Object.fromEntries(session.index.paths.filter(of).map((file) => [file, session.index.hashOf(file) ?? 'absent'])));

const slotsOf = (session: CheckSession): string => declarationHash(session.root, session.index.hashOf('hfs.json') ?? 'absent');

/** A changed declaration can require a side whose worker the analysis never ran. Restart from a new snapshot. */
export function hasStableDeclaration(session: CheckSession): boolean {
  if (session.unchanged(['hfs.json'])) return true;
  if (session.index.paths.includes('hfs.json')) throw new Error('hfs.json changed during the check. Run the check again.');
  return false;
}

/** The key of a whole-program part: the sources of its side, how it was asked, the Node major, what git ignores in the app and has staged of the side (a run asks both), and what its run read, or everything that may stand for that when it is not known: then the migrations too, which the back-end machine reads beside its side. */
const keyOfPart = (session: CheckSession, side: string, step: WholePart, key: SideKey, profile: string | undefined, marks: readonly string[] | null): string =>
  keyOfRun(session, combineHashes({ ...(step === 'machine' ? { slots: slotsOf(session) } : {}), side: marks === null ? key.key : key.sources, step, profile: profile ?? '', node: process.versions.node.split('.')[0] ?? '', ignored: contentOf(session, (file) => path.posix.basename(file) === '.gitignore'), staged: step === 'machine' ? halfStaged(session.root, side) : '', migrations: marks === null && step === 'machine' && side === 'be' ? contentOf(session, (file) => file.startsWith('db/')) : '' }), marks, side);

/** The value a record of a whole-program part carries, under everything its run read as it is now; undefined when the family runs in full or any of it changed. */
function heldOf(session: CheckSession, records: RecordSet, reuse: boolean, side: string, step: WholePart, key: SideKey | undefined, profile: string | undefined): JsonValue | undefined {
  const record = reuse && key !== undefined ? records.get(side, step) : undefined;
  if (record?.data === undefined || key === undefined || record.hash !== keyOfPart(session, side, step, key, profile, marksOfData(record.data))) return undefined;
  return (record.data as { readonly value?: JsonValue }).value;
}

/** The data of a record: the value of the run and, when it is known, what the run read. */
const runData = (value: JsonValue, marks: readonly string[] | null): JsonValue => (marks === null ? { value } : { value, marks: [...marks] });

/** The modules of the harness that judge the snapshots in the process of the check; the workers that emit them are recorded. */
const EMIT_JUDGES = [new URL('../runtime/scripts/hfs/rules/contract.mjs', import.meta.url), new URL('../emit/contracts.mjs', import.meta.url)];

/** The modules whose code judges in the rules over the tree. */
const RULE_JUDGE = new URL('../runtime/scripts/hfs/check-structure.mjs', import.meta.url);

/** What judges in the content rules: their code (judge-digest.mts), or the harness version and the whole lockfile when it cannot be read, and hfs.json, which opens the slots and is handed to every rule. */
export function rulesJudge(session: CheckSession): RulesJudge {
  const judged = fileRuleJudge(session.root, RULE_JUDGE), declared = slotsOf(session);
  return judged === null ? { judge: keyOfRun(session, declared, null) } : { judge: combineHashes({ code: judged.code, declared }), fileJudges: judged.fileJudges };
}

/** How the contract step was asked: what hfs.json says of the back end and the code that compares, whose digest is null when it cannot be read. */
const emitAsked = (session: CheckSession, be: object): { asked: string; judge: string | null } => { const judge = judgeDigest(session.root, EMIT_JUDGES, ['typescript']); return { asked: JSON.stringify({ be, judge }), judge }; };

/** The recorded answer of the contract step, under everything it read as it is now. */
const heldEmit = (session: CheckSession, records: RecordSet, reuse: boolean, be: object, key: SideKey | undefined): ContractAnswer | undefined =>
  heldOf(session, records, reuse, 'be', 'contract-emit', key, emitAsked(session, be).asked) as unknown as ContractAnswer | undefined;

/**
 * The committed snapshots against what the apps emit now. The key: the sources of the back end, what hfs.json says of it, the code that compares (judge-digest.mts, with the
 * app's compiler, which reads the event classes here) and what the workers read. A judge that cannot be read, or a worker that was not followed, leaves the wide key.
 */
async function contractEmit(session: CheckSession, records: RecordSet, reuse: boolean, input: PassInput, tracked: readonly string[], be: object, key: SideKey | undefined): Promise<{ value: ContractAnswer; reused: boolean; unfollowed?: UnfollowedRun }> {
  const { asked, judge } = emitAsked(session, be);
  const held = heldEmit(session, records, reuse, be, key);
  if (held !== undefined) return { value: held, reused: true };
  return withRecording(async (recording) => {
    const recorded = recording.heavy(input.execute);
    // A worker that died is a finding of the rule, and no verdict on the contracts: it is reported and not kept.
    let judged = true;
    const execute: HeavyNodeRun = async (request) => {
      let ended = false;
      try { const ran = await runHeavyNode(recorded, request); ended = judgedByItself(ran); return ran; } finally { judged &&= ended; }
    };
    const files = tracked.filter((file) => file.startsWith('be/')).map((file) => file.slice('be/'.length));
    const { result: emitted, seconds } = await timed(() => contractEmitFindingsAsync({ repoRoot: path.join(session.root, 'be'), files, repo: be as never, emit: (request: Parameters<typeof emitContractsAsync>[0]) => emitContractsAsync({ ...request, execute }) }));
    const value = JSON.parse(JSON.stringify({ findings: emitted.findings, apps: emitted.apps })) as ContractAnswer;
    const reads = key === undefined ? null : recording.reads(session, coveredBy(key, 'be', session.root));
    const marks = judge !== null && reads !== null && 'marks' in reads ? reads.marks : null;
    if (!judged || (reads !== null && 'unstable' in reads) || key === undefined || !session.unchanged(key.inputs, key.hashes)) records.delete('be', 'contract-emit');
    else records.put({ path: 'be', step: 'contract-emit', hash: keyOfPart(session, 'be', 'contract-emit', key, asked, marks), findings: value.findings.map(compact), data: runData(value as unknown as JsonValue, marks) });
    if (marks !== null) return { value, reused: false };
    return { value, reused: false, unfollowed: { name: 'contract emit', why: reads !== null && 'untraced' in reads ? reads.untraced : 'the code that judges could not be read', seconds } };
  });
}

/** What git may be asked about a side: the answer follows from the tracked paths and the staged blobs of the side, the ignore files of the app, and `halfStaged`. */
const SIDE_QUESTIONS: readonly (readonly string[])[] = [['check-ignore', '--stdin'], ['cat-file', '--batch'], ['diff', '--cached'], ['rev-parse', '--show-toplevel'], ['rev-parse', '--is-inside-work-tree']];

/** What the key of a side holds of what a run over it reads: its files, the names in its folders and in the workspace packages it reads built, and the questions its program puts to git inside the side. */
export function coveredBy(key: SideKey, side: string, root: string): Covered {
  const files = new Set(key.inputs), folders = new Set(key.inputs.map((file) => path.posix.dirname(file)));
  const inSide = (cwd: string): boolean => { const at = path.relative(path.resolve(root, side), path.resolve(cwd)); return at === '' || (!at.startsWith('..') && !path.isAbsolute(at)); };
  return {
    file: (file) => files.has(file),
    names: (at) => at === side || at.startsWith(`${side}/`) || folders.has(at),
    git: (args, cwd) => inSide(cwd) && SIDE_QUESTIONS.some((words) => words.every((word) => args.includes(word))),
  };
}

/** The first half of the structure pass: the contract emit and the analyses that build the program of a whole side, each reused by side key or run in a child of its own. It judges nothing. */
export async function analyseStructure(session: CheckSession, input: PassInput): Promise<StructureAnalyses> {
  const stableDeclaration = hasStableDeclaration(session);
  const { repoRoot } = input;
  const tracked = [...(input.tracked ?? trackedFiles(repoRoot))];
  const decision = session.decide(input.hfs ? 'hfs' : 'secrets');
  const records = new RecordSet(session.records(HFS_FOLDER));
  const previous = records.toArray().flatMap((record) => record.step === 'hfs' ? record.findings : []);
  const reuse = stableDeclaration && decision.mode === 'diff' && session.index.hashOf('hfs.json') !== undefined;
  const sideOf = (side: string) => sideKey(repoRoot, session.index, side);
  const keys = new Map(['be', 'fe'].map((side) => [side, sideOf(side)] as const));
  const contractFindings: CheckFinding[] = [];
  let checked = 0;
  let reused = 0;
  let contracts: PassResult['contracts'] = null;
  const sides = declaredSides(repoRoot);
  const be = sides.get('be') ?? null;
  const heavy = computesWhole(input);
  // The whole-program parts that were not judged, by name: printed in the family's line and asserted by the specs.
  const skipped: string[] = [];
  const unfollowed: UnfollowedRun[] = [];
  if (input.hfs && be !== null && !heavy) {
    const held = heldEmit(session, records, reuse, be, keys.get('be'));
    if (held === undefined) { skipped.push('contract-emit'); contracts = { status: 'skipped', reason: `the ${String(input.unmade)} could not be made` }; } else {
      reused += 1;
      contractFindings.push(...held.findings.map((finding) => ({ ...finding, side: 'be', path: `be/${finding.path}` })));
      contracts = { status: 'checked', apps: held.apps };
    }
  } else if (input.hfs && be !== null) {
    const key = keys.get('be');
    const emit = await contractEmit(session, records, reuse, input, tracked, be, key);
    if (emit.reused) reused += 1; else checked += 1;
    if (emit.unfollowed !== undefined) unfollowed.push(emit.unfollowed);
    const value = emit.value;
    contractFindings.push(...value.findings.map((finding) => ({ ...finding, side: 'be', path: `be/${finding.path}` })));
    contracts = { status: 'checked', apps: value.apps };
  }
  // The whole-program analyses no record holds run first, each in a child of its own; the rules below read their answers.
  const held = !input.hfs ? [] : [...sides].flatMap(([side, { profile }]) => (['machine', 'unused-symbol'] as const)
    .filter((step) => heldOf(session, records, reuse, side, step, keys.get(side), profile) !== undefined).map((step) => `${step} ${side}`));
  const missing: SideAnalysis[] = !input.hfs || !heavy ? [] : [...sides].flatMap(([side, { profile }]): SideAnalysis[] => {
    const sideRoot = path.join(repoRoot, side);
    return [
      ...(input.machine !== undefined || held.includes(`machine ${side}`) ? [] : [{ step: 'machine' as const, side, sideRoot }]),
      ...(held.includes(`unused-symbol ${side}`) ? [] : [{ step: 'unused-symbol' as const, side, sideRoot, files: tracked.filter((file) => file.startsWith(`${side}/`)).map((file) => file.slice(side.length + 1)), profile }]),
    ];
  });
  const answers = await analyseSides(input.execute, repoRoot, missing, { session, covered: (side) => { const key = keys.get(side); return key === undefined ? {} : { ...coveredBy(key, side, repoRoot), declarations: true }; } });
  for (const [, answer] of answers.entries) if ('value' in answer && answer.unfollowed !== undefined) unfollowed.push(answer.unfollowed);
  return { tracked, records, previous, keys, sides, contracts, contractFindings, answers, held, checked, reused, skipped, unfollowed };
}

/** The second half: the rules over the tree, which read the answers of the analyses, and the records of both. `starci app check` runs it in a process of its own (structure-judge.mts). */
export async function judgeStructure(session: CheckSession, input: JudgeInput, analyses: StructureAnalyses): Promise<PassResult> {
  const stableDeclaration = hasStableDeclaration(session);
  const { repoRoot, harness, presets } = input;
  const { records, keys, sides, contracts, answers } = analyses;
  const tracked = [...analyses.tracked];
  const decision = session.decide(input.hfs ? 'hfs' : 'secrets');
  const reuse = stableDeclaration && decision.mode === 'diff' && session.index.hashOf('hfs.json') !== undefined;
  const heavy = computesWhole(input);
  let { checked, reused } = analyses;
  const skipped = [...analyses.skipped];
  // The per-file and cross-file content rules are shared by both families: a record is read only when every selected family runs diff.
  const structure = createStructureMemo({ session, records, reuse: reuse && (!input.hfs || !input.secrets || session.decide('secrets').mode === 'diff'), root: repoRoot, tracked, ...(input.rules ?? rulesJudge(session)) });
  const extra: CheckFinding[] = [...await managedFindings({ repoRoot, tracked, presets }), ...analyses.contractFindings] as CheckFinding[];
  const reasons: Record<string, boolean> = {};
  /** The value of an analysis a record answers. The first half of the pass went through what the run read; it is not gone through again. */
  const recorded = (step: SideAnalysis['step'], side: string): JsonValue | undefined => (analyses.held.includes(`${step} ${side}`) ? (records.get(side, step)?.data as { readonly value?: JsonValue } | undefined)?.value : undefined);
  const cachedMachine: MachineFn = (call) => {
    const side = path.basename(call.repositoryRoot);
    const key = keys.get(side);
    // The record holds every violation of the side; the ones the blocking lint of this run already reports are left out here.
    const delegated = input.nativeLint?.get(side);
    const profile = sides.get(side)?.profile;
    const held = recorded('machine', side);
    if (held !== undefined) { reasons[side] = true; reused += 1; return withoutDelegated(hostData(held, session.root, path.sep) as unknown as MachineReport, delegated); }
    if (!heavy) { skipped.push(`machine (${side})`); return SKIPPED_MACHINE; }
    const report = input.machine === undefined ? answers.of('machine', side) as MachineReport : input.machine(call);
    checked += 1;
    const marks = input.machine === undefined ? answers.marksOf('machine', side) : null;
    if (key === undefined || marks === undefined || !session.unchanged(key.inputs, key.hashes)) records.delete(side, 'machine');
    else {
      records.put({ path: side, step: 'machine', hash: keyOfPart(session, side, 'machine', key, profile, marks), findings: [...report.violations, ...report.errors].map((item) => ({ path: item.path ?? side, line: item.line ?? 0, column: item.column ?? 0, rule: item.ruleId, message: item.message })), data: runData(portableData(JSON.parse(JSON.stringify(report)) as JsonValue, session.root), marks) });
    }
    return withoutDelegated(report, delegated);
  };
  // The whole-program unused-symbol analysis is a scoped step keyed on the side. Its findings are of the hfs family, so a run of `secrets` alone asks for none. The app's root
  // declares nothing it judges: the rule answers for it at once.
  const unusedMemo: UnusedSymbolMemo = {
    run: (root, compute) => {
      const side = path.basename(root);
      const key = keys.get(side);
      if (!sides.has(side) || key === undefined) return compute();
      if (!input.hfs) return [];
      const profile = sides.get(side)?.profile;
      const held = recorded('unused-symbol', side);
      if (held !== undefined) { reused += 1; return hostData(held, session.root, path.sep) as unknown as ReturnType<typeof compute>; }
      if (!heavy) { skipped.push(`unused-symbol (${side})`); return [] as ReturnType<typeof compute>; }
      const found = answers.of('unused-symbol', side) as ReturnType<typeof compute>;
      checked += 1;
      const marks = answers.marksOf('unused-symbol', side);
      if (marks === undefined || !session.unchanged(key.inputs, key.hashes)) records.delete(side, 'unused-symbol');
      else {
        const list = found as unknown as CheckFinding[];
        records.put({ path: side, step: 'unused-symbol', hash: keyOfPart(session, side, 'unused-symbol', key, profile, marks), findings: list.map(compact), data: runData(portableData(JSON.parse(JSON.stringify(found)) as JsonValue, session.root), marks) });
      }
      return found;
    },
  };
  const step = session.progress.step('hfs', 'structure', tracked.length);
  // The pass runs synchronously, so its rules pulse from their loops and the step prints its running line (every 10 s) while they work.
  const pulse = (): void => {
    const counts = structure.counts;
    step.tick(Math.min(tracked.length, counts.filesChecked + counts.filesReused), reused + counts.filesReused + counts.keyedReused + counts.unitsReused,
      checked + counts.filesChecked + counts.keyedChecked + counts.unitsChecked);
  };
  const result = withRulePulse(pulse, () => withRuleMemo(structure.memo, () => (input.hfs
    ? withUnusedSymbolMemo(unusedMemo, () => withoutBootProof(() => checkRepository({ repoRoot, harness, extraFindings: extra, machine: cachedMachine })))
    : (() => {
      const slot = withUnusedSymbolMemo(unusedMemo, () => withoutBootProof(() => checkRepo({ repoRoot, harness, extraFindings: [], surface: 'secrets' })));
      return { ...slot, machine: { status: 'skipped', reason: '--secrets alone runs the rules, not the machine' } } as RepositoryResult;
    })())));
  const filesChecked = structure.counts.filesChecked, filesReused = structure.counts.filesReused;
  const keyedChecked = structure.counts.keyedChecked + structure.counts.unitsChecked, keyedReused = structure.counts.keyedReused + structure.counts.unitsReused;
  step.tick(tracked.length, reused + filesReused + keyedReused, checked + filesChecked + keyedChecked);
  step.end();
  if (contracts) result.contracts = contracts;
  if (skipped.length > 0) result.heavySkipped = skipped;
  if (input.unmade === 'generated code') {
    result.findings = result.findings.filter((finding) => finding.code !== WIRE_GENERATED);
    result.counts = summarize(result.findings);
    result.ok = result.counts.error === 0;
  }
  if (!input.hfs) {
    result.findings = result.findings.filter((finding) => SECRET_CODES.has(finding.code));
    result.counts = summarize(result.findings);
    result.ok = result.counts.error === 0;
  }
  records.retain(FILE_RULES_STEP, structure.files);
  records.retainPrefix(RULE_STEP_PREFIX, new Set(['.', 'be', 'fe']));
  for (const [step, paths] of structure.units) records.retain(step, paths);
  // Only an HFS pass visits every unit family. Secrets never collects package imports.
  if (input.hfs) records.dropPrefixExcept(UNIT_STEP_PREFIX, new Set(structure.units.keys()));
  // Every rule receives the declaration. A moving snapshot cannot publish a verdict, even for a spacing edit.
  const stable = session.unchanged(['hfs.json']);
  if (input.hfs) {
    const live = new Set(['be', 'fe']);
    records.retain('machine', live);
    records.retain('unused-symbol', live);
    records.retain('contract-emit', new Set(['be']));
    // The always-run rules still record their findings, so the next run can say what is new and what is known. A pass that skipped a heavy part holds a partial
    // set, so it leaves those records as the last complete pass wrote them.
    if (skipped.length === 0) for (const record of findingRecords(result.findings.filter((finding) => !SECRET_CODES.has(finding.code)), session.index.hashOf.bind(session.index), 'hfs')) records.put(record);
    const seen = new Set(result.findings.map((finding) => finding.path ?? '.'));
    if (skipped.length === 0) records.retain('hfs', seen);
  }
  if (stable) session.replace(HFS_FOLDER, records.toArray());
  const moved = [...structure.rechecked].map(([id, count]) => `${id}: ${String(count)}`).join(', ');
  const detail = moved ? ` (changed file rules: ${moved})` : '';
  const hfsFindings = result.findings.filter((finding) => !SECRET_CODES.has(finding.code));
  const report = input.hfs
    ? makeReport({ family: 'hfs', mode: decision.mode, reason: decision.reason + detail, checked: checked + filesChecked + keyedChecked, reused: reused + filesReused + keyedReused, previous: analyses.previous, current: hfsFindings.map(compact) })
    : null;
  if (report) session.report(report);
  let secretsReport: FamilyReport | null = null;
  if (input.secrets) {
    const secretDecision = session.decide('secrets');
    const prior = session.records(SECRETS_FOLDER);
    const secretFindings = result.findings.filter((finding) => SECRET_CODES.has(finding.code));
    if (stable) session.replace(SECRETS_FOLDER, safeSecretRecords(findingRecords(secretFindings, session.index.hashOf.bind(session.index), 'secrets')));
    secretsReport = makeReport({ family: 'secrets', mode: secretDecision.mode, reason: secretDecision.reason + detail, checked: filesChecked, reused: filesReused, previous: prior.flatMap((record) => record.findings.map(safeSecretFinding)), current: secretFindings.map((finding) => safeSecretFinding(compact(finding))) });
    session.report(secretsReport);
  }
  return { result, contracts, machineReused: reasons, report, secretsReport, heavySkipped: skipped, unfollowed: analyses.unfollowed };
}
