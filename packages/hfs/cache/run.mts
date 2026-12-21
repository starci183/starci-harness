// run.mts - the app pass of `starci app check`: the structure, format, db and wiring families as steps of the check graph (schedule.mts), and the one
// merge of their findings (the Vietnamese why of every code) into the result the verb prints and the gate judges, so the two verbs never hold
// two answers for one tree.
import type { HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { skillRoot } from '../runtime/engine/runtime-root.mjs';
import { readWhy, type CheckFinding, type RepositoryResult } from '../runtime/scripts/hfs/check.mjs';
import { summarize, withWhy } from '../runtime/scripts/hfs/check-results.mjs';
import { withLandedMigrationsKnown } from '../runtime/scripts/hfs/rules/database-landed.mjs';
import type { MachineFn } from '../runtime/scripts/hfs/check.mjs';
import type { Presets } from '../sync/index.mjs';
import type { Prettier } from '../sync/format.mjs';
import { buildPackages, builtPackagesOf } from './built-packages.mjs';
import { runCodegen } from './codegen.mjs';
import { runDbFamily } from './db-family.mjs';
import { runFormatFamily } from './format-family.mjs';
import { runStructurePass, type PassResult } from './hfs-family.mjs';
import type { ParityRun } from './parity-family.mjs';
import { toolCacheDir } from './run-log.mjs';
import { runWiringFamily } from './wiring-family.mjs';
import { FAMILIES, type CheckSession, type FamilyId, type FamilyReport } from './types.mjs';

/** The families of a run with no selector. Families a work package adds register in `extraFamilies`. */
export const DEFAULT_FAMILIES: readonly FamilyId[] = FAMILIES.filter((family) => ['hfs', 'format', 'db', 'secrets', 'wiring', 'types', 'lint', 'test', 'sonar', 'uiaudit'].includes(family));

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
  /** The governed command port of the step: with it the structure step generates the app's wire types first (see `runStructureStep`). */
  readonly parity?: ParityRun | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
  /** False at the fast level: the structure step runs without the heavy hfs parts (gate-cost.mts HEAVY_HFS_PARTS). Default true. */
  readonly heavy?: boolean | undefined;
  /** A seam for specs: the architecture machine of the structure pass. */
  readonly machine?: MachineFn | undefined;
  readonly nativeLint?: ReadonlyMap<string, ReadonlySet<string>> | undefined;
}

export interface AppRunResult extends RepositoryResult {
  readonly families: readonly FamilyReport[];
  /** The wiring proof, when the wiring family ran. */
  wiring?: { status: string; apps: string[]; findings: CheckFinding[] };
}

/** What the app pass steps answered, each set by its own step: the structure pass, and the findings of format, db and wiring. */
export interface AppPassParts {
  pass?: PassResult | null;
  format?: CheckFinding[];
  db?: CheckFinding[];
  wiring?: { status: string; apps: string[]; findings: CheckFinding[] };
}

const emptyResult = (repoRoot: string, tracked: number): RepositoryResult => ({
  ok: true, repoRoot, manifest: '', profile: null, apps: [], tracked, findings: [], counts: summarize([]),
  machine: { status: 'skipped', reason: 'the structure family was not selected' },
});

/**
 * The structure step (`hfs`, and `secrets`, which the same pass finds). The hfs rules judge generated output that is gitignored (FE_WIRE_GENERATED, R52: the GraphQL
 * wire types and their `.schema-sha256` stamp), yet the graph runs this step before `types`, which generates it: on a fresh worktree the first check was red for a
 * tree whose code was right. So the app's declared `codegen` runs first whenever its stamp is stale or an output is absent (`runCodegen` skips it otherwise, and the
 * `types` step then finds its stamp fresh and skips it too). The rule still judges the real disk afterwards; a generation that fails is left to the `types` step, which
 * reports it as TYPES_CODEGEN_FAILED, and the rule reports the absence it leaves.
 *
 * The workspace packages a side reads through a build output are built next, the same builds the `types` step runs (built-packages.mts, skipped while their stamp
 * holds): the architecture machine resolves the types of what it judges, and against a missing or stale `dist` it proves fewer contracts, so a run before the
 * builds (a warm round on a fresh tree) and a run after them wrote two records under one key. Built first, the record is a function of the tracked tree. A build
 * that fails (or a failed codegen) is left to the `types` step to report, and the whole-program steps of this run write no record (`unbuilt`).
 */
export async function runStructureStep(input: AppRunInput, parts: AppPassParts): Promise<void> {
  const { selected } = input;
  let unbuilt = false;
  if (input.parity !== undefined && selected.has('hfs')) {
    const env = input.env ?? process.env;
    const generated = await runCodegen({ session: input.session, repoRoot: input.repoRoot, toolCacheDir: toolCacheDir(input.repoRoot, env), env, run: input.parity });
    const built = builtPackagesOf(input.repoRoot, input.tracked);
    if (generated.state === 'failed') unbuilt = true;
    else if (built.length > 0) unbuilt = (await buildPackages({ session: input.session, repoRoot: input.repoRoot, built, toolCacheDir: toolCacheDir(input.repoRoot, env), env, run: input.parity })).failed.length > 0;
  }
  parts.pass = await runStructurePass(input.session, { repoRoot: input.repoRoot, harness: input.harness, presets: input.presets, tracked: input.tracked, hfs: selected.has('hfs'), secrets: selected.has('secrets'), execute: input.execute, machine: input.machine, nativeLint: input.nativeLint, unbuilt, heavy: input.heavy !== false });
}

/** The format step. */
export async function runFormatStep(input: AppRunInput, parts: AppPassParts): Promise<void> {
  parts.format = (await runFormatFamily(input.session, { files: input.only ?? input.tracked, prettier: input.prettier })).findings;
}

/** The db step. */
export async function runDbStep(input: AppRunInput, parts: AppPassParts): Promise<void> {
  parts.db = (await runDbFamily(input.session, { repoRoot: input.repoRoot, tracked: input.tracked, base: input.base })).findings;
}

/** The wiring step: the boot proof. */
export async function runWiringStep(input: AppRunInput, parts: AppPassParts): Promise<void> {
  const proved = await runWiringFamily(input.session, { repoRoot: input.repoRoot, files: input.tracked, execute: input.execute });
  parts.wiring = { status: proved.wiring.status, apps: proved.wiring.apps, findings: proved.wiring.findings as unknown as CheckFinding[] };
}

/** Merges what the app pass steps answered into one result, in family order whatever order they ended in. The caller flushes the session. */
export function mergeAppPass(input: Pick<AppRunInput, 'repoRoot' | 'tracked' | 'base'>, parts: AppPassParts, reports: readonly FamilyReport[]): AppRunResult {
  const { repoRoot } = input;
  const base: RepositoryResult = parts.pass?.result ?? emptyResult(repoRoot, input.tracked.length);
  const extra: CheckFinding[] = [...(parts.format ?? []), ...(parts.db ?? []), ...(parts.wiring?.findings ?? [])];
  const judged = extra.length === 0 ? [] : withWhy(extra, readWhy(skillRoot, [...new Set(extra.map((finding) => finding.code))])) as CheckFinding[];
  // A family's findings reach the result once: the pass already holds the ones the always-run rules produced. A migration already on the
  // base is immutable, so what only a rewrite of it could clear is reported as a known item (R259, database-landed.mts).
  const findings = withLandedMigrationsKnown([...base.findings, ...judged], { repoRoot, base: input.base });
  const counts = summarize(findings);
  return { ...base, findings, counts, ok: counts.error === 0, families: reports, ...(parts.wiring ? { wiring: parts.wiring } : {}) };
}

