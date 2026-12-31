// run.mts - the app pass of `starci app check`: the structure and format families as steps of the check graph (schedule.mts), and the one
// merge of their findings (the Vietnamese why of every code) into the result the verb prints and the gate judges, so the two verbs never hold
// two answers for one tree.
import type { HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { skillRoot } from '../runtime/engine/runtime-root.mjs';
import { readWhy, type CheckFinding, type RepositoryResult } from '../runtime/scripts/hfs/check.mjs';
import { summarize, withWhy } from '../runtime/scripts/hfs/check-results.mjs';
import { withLandedMigrationsKnown } from '../runtime/scripts/hfs/rules/database-landed.mjs';
import type { Presets } from '../managed/index.mjs';
import type { Prettier } from '../managed/format.mjs';
import { formatFindings, formattable } from '../managed/format.mjs';
import { makeReport } from './report.mjs';
import { analyseStructure, type PassInput, type PassResult, type StructureAnalyses } from './hfs-family.mjs';
import { unmadeOf, type Prepared } from './prepare.mjs';
import { judgeStructureApart } from './structure-judge.mjs';
import { APP_CHECK_FAMILIES, type CheckSession, type FamilyId, type FamilyReport } from './types.mjs';

/** The families of a run with no selector. Families a work package adds register in `extraFamilies`. */
export const DEFAULT_FAMILIES: readonly FamilyId[] = APP_CHECK_FAMILIES.filter((family) => family !== 'audit');

export interface AppRunInput {
  readonly repoRoot: string;
  readonly execute?: HeavyNodeRun | undefined;
  readonly tracked: readonly string[];
  readonly session: CheckSession;
  readonly selected: ReadonlySet<FamilyId>;
  readonly harness?: { version?: string } | undefined;
  readonly presets?: Presets | undefined;
  readonly prettier?: Prettier | undefined;
  /** Limits the formatter to these app-relative files. */
  readonly only?: readonly string[] | undefined;
  /** The ref the baseline database rules compare with, when the caller names one. */
  readonly base?: string | undefined;
  /** What the `prepare` step generated and built. */
  readonly prepared?: Prepared | undefined;
  readonly nativeLint?: ReadonlyMap<string, ReadonlySet<string>> | undefined;
}

export interface AppRunResult extends RepositoryResult {
  readonly families: readonly FamilyReport[];
}

/** What the app pass steps answered, each set by its own step: the structure pass, and the findings of format. */
export interface AppPassParts {
  pass?: PassResult | null;
  format?: CheckFinding[];
}

const emptyResult = (repoRoot: string, tracked: number): RepositoryResult => ({
  ok: true, repoRoot, manifest: '', profile: null, apps: [], tracked, findings: [], counts: summarize([]),
  machine: { status: 'skipped', reason: 'the structure family was not selected' },
});

const passInput = (input: AppRunInput): PassInput => ({
  repoRoot: input.repoRoot, harness: input.harness, presets: input.presets, tracked: input.tracked, hfs: input.selected.has('hfs'), secrets: input.selected.has('secrets'),
  execute: input.execute, unmade: unmadeOf(input.prepared),
});

/**
 * The analyses of the structure step, in children of their own. They run after `prepare`: the architecture machine resolves the types of what it judges, and against a missing or
 * stale `dist` or `__generated__` it proves fewer contracts, so its record would not be a function of the tracked tree. When `prepare` could not make
 * one, no analysis is computed (`unmade`).
 */
export const runAnalysesStep = (input: AppRunInput): Promise<StructureAnalyses> => analyseStructure(input.session, passInput(input));

/** The structure step (`hfs`, and `secrets`, which the same pass finds): the rules over the tree with the answers of the analyses, in a child of their own. They judge generated output on the real disk (FE_WIRE_GENERATED, `fe-wire-generated`), so they too read what `prepare` made. */
export async function runStructureStep(input: AppRunInput, analyses: StructureAnalyses, parts: AppPassParts): Promise<void> {
  parts.pass = await judgeStructureApart(input.session, { ...passInput(input), nativeLint: input.nativeLint }, analyses);
}

/** The format step: Prettier over every formattable tracked file the tree holds, each run; no verdict is kept. */
export async function runFormatStep(input: AppRunInput, parts: AppPassParts): Promise<void> {
  const { session, prettier, execute } = input;
  const files = formattable(input.only ?? input.tracked).filter((file) => session.index.hashOf(file) !== undefined);
  const step = session.progress.step('format', 'prettier', files.length);
  const findings = await formatFindings({ repoRoot: session.root, files, prettier, execute, onProgress: (done) => step.tick(done, 0, done) });
  step.end();
  parts.format = findings;
  session.report(makeReport({ family: 'format', mode: 'full', reason: 'every file is judged, nothing is kept', checked: files.length, reused: 0, previous: [], current: findings.map((found) => ({ path: found.path, line: 0, column: 0, rule: found.code, message: found.message })) }));
}

/** Merges what the app pass steps answered into one result, in family order whatever order they ended in. The caller flushes the session. */
export function mergeAppPass(input: Pick<AppRunInput, 'repoRoot' | 'tracked' | 'base'>, parts: AppPassParts, reports: readonly FamilyReport[]): AppRunResult {
  const { repoRoot } = input;
  const base: RepositoryResult = parts.pass?.result ?? emptyResult(repoRoot, input.tracked.length);
  const extra: CheckFinding[] = parts.format ?? [];
  const judged = extra.length === 0 ? [] : withWhy(extra, readWhy(skillRoot, [...new Set(extra.map((finding) => finding.code))])) as CheckFinding[];
  // A family's findings reach the result once: the pass already holds the ones the always-run rules produced. A migration already on the
  // base is immutable, so what only a rewrite of it could clear is reported as a known item (`db-migration-shape`, database-landed.mts).
  const findings = withLandedMigrationsKnown([...base.findings, ...judged], { repoRoot, base: input.base });
  const counts = summarize(findings);
  return { ...base, findings, counts, ok: counts.error === 0, families: reports };
}
