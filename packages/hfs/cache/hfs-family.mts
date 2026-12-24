// hfs-family.mts - the families that read the structure of the app: `--hfs` (slots, tree, pins, managed files against their templates, the content
// rules of the app pass, the architecture machine's check surface, the contract emit) and `--secrets` (plaintext secrets, sealed custody, untracked
// secret files, which the same pass finds). The cheap rules always run: they read untracked entries and git state the index does not hold. The
// costly whole-program parts are scoped steps keyed on the side: the architecture machine per side, the contract emit on the back-end side.
import path from 'node:path';
import type { HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { WIRE_GENERATED } from '../runtime/scripts/hfs/rules/frontend-tree.mjs';
import type { Unmade } from './prepare.mjs';
import { checkRepo, checkRepository, trackedFiles, type CheckFinding, type MachineFn, type MachineReport, type RepositoryResult } from '../runtime/scripts/hfs/check.mjs';
import { withoutBootProof } from '../runtime/scripts/hfs/rules/boot-proof.mjs';
import { withUnusedSymbolMemo, type UnusedSymbolMemo } from '../runtime/scripts/hfs/rules/unused-symbol.mjs';
import { contractEmitFindingsAsync } from '../runtime/scripts/hfs/rules/contract.mjs';
import { loadSlotManifest, readRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';
import { emitContractsAsync } from '../emit/contracts.mjs';
import { summarize } from '../runtime/scripts/hfs/check-results.mjs';
import { managedFindings } from '../managed/managed.mjs';
import type { Presets } from '../managed/index.mjs';
import { withRuleMemo, withRulePulse } from '../runtime/scripts/hfs/rule-memo.mjs';
import { RecordSet, hostData, portableData, scopedStep } from './records.mjs';
import { FILE_RULES_STEP, RULE_STEP_PREFIX, UNIT_STEP_PREFIX, createStructureMemo } from './structure-memo.mjs';
import { makeReport } from './report.mjs';
import { SECRETS_FOLDER, SECRET_CODES, safeSecretFinding, safeSecretRecords } from './secret-records.mjs';
import { withoutDelegated } from '../runtime/scripts/hfs/architecture/surface.mjs';
import { analyseSides, type SideAnalysis, type SideAnswers } from './side-analysis.mjs';
import { sideKey, type SideKey } from './side-key.mjs';
import type { CacheRecord, CheckSession, FamilyReport, Finding, JsonValue } from './types.mjs';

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
  /** The heavy parts the fast level skipped (their side changed since their record); empty at the full level and whenever every record held. */
  readonly heavySkipped: readonly string[];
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
   * False at the fast level (gate-cost.mts HEAVY_HFS_PARTS): the contract emit, the architecture machine and the unused-symbol analysis serve their committed
   * record when it still holds (the side they key on is unchanged) and are otherwise skipped, never computed; the file rules run as always. Default true.
   */
  readonly heavy?: boolean | undefined;
  /**
   * What the sides read and this run could not make (prepare.mts). The whole-program parts would judge an incomplete program, so each serves its record if that still holds and is
   * otherwise not judged, as at the fast level; and that generated code is absent or stale is the finding of the generation alone.
   */
  readonly unmade?: Unmade | undefined;
}

/** What the judge half of the pass reads beside the analyses. `nativeLint` names what the blocking lint of this run reports itself. */
export type JudgeInput = PassInput & { readonly nativeLint?: ReadonlyMap<string, ReadonlySet<string>> | undefined };

/** Whether the pass computes a whole-program part that no record holds. */
const computesWhole = (input: PassInput): boolean => input.heavy !== false && input.unmade === undefined;

/** The empty report of a machine that was not judged: at the fast level, or on a side that reads what could not be made. */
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
  /** The parts computed and reused so far, and the ones the fast level left to the main cut. */
  readonly checked: number;
  readonly reused: number;
  readonly skipped: readonly string[];
}

/** The record of a whole-program part under the key of its side; undefined when the family runs in full or the side changed. */
const heldOf = (records: RecordSet, reuse: boolean, side: string, step: SideAnalysis['step'], key: string | undefined): JsonValue | undefined => (reuse && key !== undefined ? records.matching(side, step, key)?.data : undefined);

/** The first half of the structure pass: the contract emit and the analyses that build the program of a whole side, each reused by side key or run in a child of its own. It judges nothing. */
export async function analyseStructure(session: CheckSession, input: PassInput): Promise<StructureAnalyses> {
  const { repoRoot } = input;
  const tracked = [...(input.tracked ?? trackedFiles(repoRoot))];
  const decision = session.decide(input.hfs ? 'hfs' : 'secrets');
  const records = new RecordSet(session.records(HFS_FOLDER));
  const previous = records.toArray().flatMap((record) => record.step === 'hfs' ? record.findings : []);
  const reuse = decision.mode === 'diff';
  const sideOf = (side: string) => sideKey(repoRoot, session.index, side);
  const keys = new Map(['be', 'fe'].map((side) => [side, sideOf(side)] as const));
  const contractFindings: CheckFinding[] = [];
  let checked = 0;
  let reused = 0;
  let contracts: PassResult['contracts'] = null;
  const sides = declaredSides(repoRoot);
  const be = sides.get('be') ?? null;
  const heavy = computesWhole(input);
  // The heavy parts that were not judged, by name: printed in the family's line and asserted by the specs.
  const skipped: string[] = [];
  if (input.hfs && be !== null && !heavy) {
    const key = keys.get('be');
    const held = reuse && key !== undefined ? records.matching('be', 'contract-emit', key.key) : undefined;
    if (held?.data === undefined) { skipped.push('contract-emit'); contracts = { status: 'skipped', reason: input.unmade === undefined ? 'a heavy part: the fast level leaves it to the main cut' : `the ${input.unmade} could not be made` }; } else {
      reused += 1;
      const value = held.data as { findings: CheckFinding[]; apps: unknown[] };
      contractFindings.push(...value.findings.map((finding) => ({ ...finding, side: 'be', path: `be/${finding.path}` })));
      contracts = { status: 'checked', apps: value.apps };
    }
  } else if (input.hfs && be !== null) {
    const bePrefix = 'be/';
    const key = keys.get('be');
    const emit = await scopedStep(session, records, {
      path: 'be', step: 'contract-emit', key: key?.key ?? 'none', reuse, inputs: key?.inputs ?? [], captured: key?.hashes ?? {},
      compute: async () => {
        const files = tracked.filter((file) => file.startsWith(bePrefix)).map((file) => file.slice(bePrefix.length));
        const emitted = await contractEmitFindingsAsync({ repoRoot: path.join(repoRoot, 'be'), files, repo: be as never, emit: (request: Parameters<typeof emitContractsAsync>[0]) => emitContractsAsync({ ...request, execute: input.execute }) });
        return JSON.parse(JSON.stringify({ findings: emitted.findings, apps: emitted.apps })) as JsonValue;
      },
      compact: (value) => ((value as { findings: CheckFinding[] }).findings).map(compact),
    });
    if (emit.reused) reused += 1; else checked += 1;
    const value = emit.value as { findings: CheckFinding[]; apps: unknown[] };
    contractFindings.push(...value.findings.map((finding) => ({ ...finding, side: 'be', path: `be/${finding.path}` })));
    contracts = { status: 'checked', apps: value.apps };
  }
  // The whole-program analyses no record holds run first, each in a child of its own; the rules below read their answers.
  const missing: SideAnalysis[] = !input.hfs || !heavy ? [] : [...sides].flatMap(([side, { profile }]): SideAnalysis[] => {
    const sideRoot = path.join(repoRoot, side);
    const key = keys.get(side)?.key;
    return [
      ...(input.machine !== undefined || heldOf(records, reuse, side, 'machine', key) !== undefined ? [] : [{ step: 'machine' as const, side, sideRoot }]),
      ...(heldOf(records, reuse, side, 'unused-symbol', key) !== undefined ? [] : [{ step: 'unused-symbol' as const, side, sideRoot, files: tracked.filter((file) => file.startsWith(`${side}/`)).map((file) => file.slice(side.length + 1)), profile }]),
    ];
  });
  return { tracked, records, previous, keys, sides, contracts, contractFindings, answers: await analyseSides(input.execute, repoRoot, missing), checked, reused, skipped };
}

/** The second half: the rules over the tree, which read the answers of the analyses, and the records of both. `starci app check` runs it in a process of its own (structure-judge.mts). */
export async function judgeStructure(session: CheckSession, input: JudgeInput, analyses: StructureAnalyses): Promise<PassResult> {
  const { repoRoot, harness, presets } = input;
  const { records, keys, sides, contracts, answers } = analyses;
  const tracked = [...analyses.tracked];
  const decision = session.decide(input.hfs ? 'hfs' : 'secrets');
  const reuse = decision.mode === 'diff';
  const heavy = computesWhole(input);
  let { checked, reused } = analyses;
  const skipped = [...analyses.skipped];
  // The per-file and cross-file content rules are shared by both families: a record is read only when every selected family runs diff.
  const structure = createStructureMemo({ session, records, reuse: reuse && (!input.hfs || !input.secrets || session.decide('secrets').mode === 'diff'), root: repoRoot, tracked });
  const extra: CheckFinding[] = [...await managedFindings({ repoRoot, tracked, presets }), ...analyses.contractFindings] as CheckFinding[];
  const reasons: Record<string, boolean> = {};
  const cachedMachine: MachineFn = (call) => {
    const side = path.basename(call.repositoryRoot);
    const key = keys.get(side);
    // The record holds every violation of the side; the ones the blocking lint of this run already reports are left out here.
    const delegated = input.nativeLint?.get(side);
    const held = heldOf(records, reuse, side, 'machine', key?.key);
    if (held !== undefined) { reasons[side] = true; reused += 1; return withoutDelegated(hostData(held, session.root, path.sep) as unknown as MachineReport, delegated); }
    if (!heavy) { skipped.push(`machine (${side})`); return SKIPPED_MACHINE; }
    const report = input.machine === undefined ? answers.of('machine', side) as MachineReport : input.machine(call);
    checked += 1;
    if (key !== undefined && session.unchanged(key.inputs, key.hashes)) {
      records.put({ path: side, step: 'machine', hash: key.key, findings: [...report.violations, ...report.errors].map((item) => ({ path: item.path ?? side, line: item.line ?? 0, column: item.column ?? 0, rule: item.ruleId, message: item.message })), data: portableData(JSON.parse(JSON.stringify(report)) as JsonValue, session.root) });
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
      const held = heldOf(records, reuse, side, 'unused-symbol', key.key);
      if (held !== undefined) { reused += 1; return hostData(held, session.root, path.sep) as unknown as ReturnType<typeof compute>; }
      if (!heavy) { skipped.push(`unused-symbol (${side})`); return [] as ReturnType<typeof compute>; }
      const found = answers.of('unused-symbol', side) as ReturnType<typeof compute>;
      checked += 1;
      if (session.unchanged(key.inputs, key.hashes)) {
        const list = found as unknown as CheckFinding[];
        records.put({ path: side, step: 'unused-symbol', hash: key.key, findings: list.map(compact), data: portableData(JSON.parse(JSON.stringify(found)) as JsonValue, session.root) });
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
      const slot = withUnusedSymbolMemo(unusedMemo, () => withoutBootProof(() => checkRepo({ repoRoot, harness, extraFindings: [], surface: 'check' })));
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
  records.dropPrefixExcept(UNIT_STEP_PREFIX, new Set(structure.units.keys()));
  if (!input.hfs) session.replace(HFS_FOLDER, records.toArray());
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
    session.replace(HFS_FOLDER, records.toArray());
  }
  const hfsFindings = result.findings.filter((finding) => !SECRET_CODES.has(finding.code));
  const report = input.hfs
    ? makeReport({ family: 'hfs', mode: decision.mode, reason: decision.reason, checked: checked + filesChecked + keyedChecked, reused: reused + filesReused + keyedReused, previous: analyses.previous, current: hfsFindings.map(compact) })
    : null;
  if (report) session.report(report);
  let secretsReport: FamilyReport | null = null;
  if (input.secrets) {
    const secretDecision = session.decide('secrets');
    const prior = session.records(SECRETS_FOLDER);
    const secretFindings = result.findings.filter((finding) => SECRET_CODES.has(finding.code));
    session.replace(SECRETS_FOLDER, safeSecretRecords(findingRecords(secretFindings, session.index.hashOf.bind(session.index), 'secrets')));
    secretsReport = makeReport({ family: 'secrets', mode: secretDecision.mode, reason: secretDecision.reason, checked: filesChecked, reused: filesReused, previous: prior.flatMap((record) => record.findings.map(safeSecretFinding)), current: secretFindings.map((finding) => safeSecretFinding(compact(finding))) });
    session.report(secretsReport);
  }
  return { result, contracts, machineReused: reasons, report, secretsReport, heavySkipped: skipped };
}
