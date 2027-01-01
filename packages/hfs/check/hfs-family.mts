// hfs-family.mts - the structure pass of `starci app check`, which answers `--gate hfs` (slots, tree, pins, managed files against their templates, the rules of the app pass, the molds of
// each side, the contract emit) and `--gate secrets` (plaintext secrets, sealed custody, untracked secret files, which the same pass finds). Every run judges everything and keeps
// nothing. The rules hold the text of every file they judge, so they run in a child of their own (hfs-worker.mts), beside the children that emit the contracts.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTempDir } from '../runtime/scripts/api/fs/make-temp-dir.mjs';
import { completedNode, runHeavyNode, type HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { skillRoot } from '../runtime/engine/runtime-root.mjs';
import { WIRE_GENERATED } from '../runtime/scripts/hfs/rules/fe/frontend-tree.mjs';
import type { Unmade } from './prepare.mjs';
import { checkRepo, checkRepository, checkScope, readWhy, sidesOfApp, trackedFiles, type CheckFinding, type RepositoryResult, type Scope } from '../runtime/scripts/hfs/check/check-structure.mjs';
import { withoutBootProof } from '../runtime/scripts/hfs/rules/be/boot-proof.mjs';
import { contractEmitFindingsAsync } from '../runtime/scripts/hfs/rules/be/contract.mjs';
import { loadSlotManifest, readRepoDeclaration } from '../runtime/scripts/hfs/slot/slots.mjs';
import { emitContractsAsync } from '../emit/contracts.mjs';
import { summarize, withWhy } from '../runtime/scripts/hfs/check/check-results.mjs';
import { managedFindings } from '../managed/managed.mjs';
import type { Presets } from '../managed/index.mjs';
import { shareReading, SourceReading, withReading, type SharedReading } from '../runtime/scripts/hfs/tree/source-reading.mjs';
import { shareTexts, TreeTexts, withTexts, type SharedTexts } from '../runtime/scripts/lib/tree-texts.mjs';
import { judgeApart, partsOf, rulesThreads } from './hfs-threads.mjs';
import { SECRET_CODES } from '../runtime/scripts/lib/secret-codes.mjs';
import type { CheckSession, FamilyId } from './types.mjs';

export { SECRET_CODES };

interface Contracts { readonly status: string; readonly reason?: string; readonly apps?: unknown[] }

/** What the structure pass answers. */
export interface PassResult {
  /** The whole-app check result of the pass (the shape `printCheck` reads), or the slot result when only secrets were asked for. */
  readonly result: RepositoryResult;
  /** What was not judged, by name: it reads what this run could not make. */
  readonly skipped: readonly string[];
}

/** What the rules are handed, as plain data. */
export interface RulesInput {
  readonly repoRoot: string;
  readonly harness?: { version?: string } | undefined;
  readonly presets?: Presets | undefined;
  readonly tracked?: readonly string[] | undefined;
  /** Which families the run selected: the pass runs whole for hfs, light (slots and rules, no molds) for secrets alone. */
  readonly hfs: boolean;
}

export interface PassInput extends RulesInput {
  readonly execute?: HeavyNodeRun | undefined;
  readonly secrets: boolean;
  /** What this run could not make (prepare.mts): the contracts are not emitted then, and that generated code is absent or stale is the finding of the generation alone. */
  readonly unmade?: Unmade | undefined;
}

/** What the child is handed on disk: the input, and the file its answer goes to. */
export interface RulesJob { readonly answer: string; readonly input: RulesInput }

/** What the child answers: what it judged, or the error the rules threw. */
export type RulesAnswer = { readonly result: RepositoryResult } | { readonly error: { readonly message: string; readonly code?: string | undefined } };

/** Runs `run` with the texts of the tracked files and the reading of the sources held for its length, in the form its threads can share. */
const inRun = <T,>(repoRoot: string, run: (shared: { texts: SharedTexts; reading: SharedReading }) => Promise<T>): Promise<T> => {
  const texts = shareTexts(repoRoot, trackedFiles(repoRoot)), reading = shareReading(texts.files.length);
  return withTexts(new TreeTexts(texts), () => withReading(new SourceReading(reading), () => run({ texts, reading })));
};

/** The child's half: the rules over the tree and the molds of each side. */
export const judgeRules = ({ repoRoot, harness, presets, tracked = trackedFiles(repoRoot), hfs }: RulesInput): Promise<RepositoryResult> => inRun(repoRoot, async (shared) => {
  if (!hfs) return withoutBootProof(() => ({ ...checkRepo({ repoRoot, harness, surface: 'secrets' }), molds: { status: 'skipped', reason: 'the secrets alone were asked for' } }));
  const parts = partsOf(sidesOfApp(repoRoot)), threads = rulesThreads(parts.length);
  if (threads === 0) {
    const extraFindings = await managedFindings({ repoRoot, tracked, presets }) as CheckFinding[];
    return withoutBootProof(() => checkRepository({ repoRoot, harness, extraFindings }));
  }
  // The root is judged here: its rules load the extension of the project, whose codes the answer names.
  const { root, managed, molds, scopes } = await judgeApart({ repoRoot, harness, presets, tracked, ...shared, parts }, threads, () => withoutBootProof(() => checkScope({ repoRoot, harness, scope: 'root', tracked: [...shared.texts.files] })));
  return withoutBootProof(() => checkRepository({ repoRoot, harness, extraFindings: managed, judged: { molds, scopes: new Map<Scope, CheckFinding[]>([['root', root], ...scopes]) } }));
});

/**
 * What keeps the child below a gigabyte on an app of twenty thousand sources. The parser of PostgreSQL is WebAssembly, and optimizing its code takes half a gigabyte for a few
 * seconds of parsing; a heap left to itself grows to several times what it holds, once for every thread.
 */
const MEMORY = ['--liftoff-only', '--heap-growing-percent=40', '--max-semi-space-size=8'];
const WORKER = fileURLToPath(new URL('./hfs-worker.mjs', import.meta.url));

async function judgeInChild({ execute, repoRoot, harness, presets, tracked, hfs }: PassInput): Promise<RepositoryResult> {
  const folder = makeTempDir('hfs-rules-');
  try {
    const answer = path.join(folder, 'answer.json'), job = path.join(folder, 'job.json'), label = 'app check hfs rules';
    fs.writeFileSync(job, JSON.stringify({ answer, input: { repoRoot, harness, presets, tracked, hfs } } satisfies RulesJob));
    const ran = completedNode(await runHeavyNode(execute, { kind: 'tsc', cacheMode: 'no-cache', label, args: [...MEMORY, WORKER, job], cwd: repoRoot, maxBuffer: 64 * 1024 * 1024 }), label);
    if (ran.status !== 0) throw Object.assign(new Error(`${label} did not complete (exit ${String(ran.status)}): ${ran.stderr.trim().split('\n').slice(-5).join(' | ')}`), { code: 'HFS_NODE_INCOMPLETE' });
    const judged = JSON.parse(fs.readFileSync(answer, 'utf8')) as RulesAnswer;
    if ('error' in judged) throw Object.assign(new Error(judged.error.message), judged.error.code === undefined ? {} : { code: judged.error.code });
    return judged.result;
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
}

/** What hfs.json says of the back end; null when it declares none or is not valid (the rules report that themselves). */
const declaredBackEnd = (repoRoot: string): object | null => {
  try { return readRepoDeclaration(loadSlotManifest(), repoRoot).sides?.be ?? null; } catch { return null; }
};

/** The committed contract snapshots against what the apps emit now. */
async function judgeContracts({ execute, repoRoot, tracked = trackedFiles(repoRoot), hfs, unmade }: PassInput): Promise<{ contracts: Contracts | null; findings: CheckFinding[] }> {
  const be = hfs ? declaredBackEnd(repoRoot) : null;
  if (be === null) return { contracts: null, findings: [] };
  if (unmade !== undefined) return { contracts: { status: 'skipped', reason: `the ${unmade} could not be made` }, findings: [] };
  const files = tracked.filter((file) => file.startsWith('be/')).map((file) => file.slice('be/'.length));
  const emitted = await contractEmitFindingsAsync({ repoRoot: path.join(repoRoot, 'be'), files, repo: be as never, emit: (request: Parameters<typeof emitContractsAsync>[0]) => emitContractsAsync({ ...request, execute }) });
  return { contracts: { status: 'checked', apps: emitted.apps }, findings: (emitted.findings as CheckFinding[]).map((finding) => ({ ...finding, side: 'be', path: `be/${finding.path ?? ''}` })) };
}


/** The structure pass: the rules and the contract emit, each in children of its own, and what they found in one result. */
export async function structurePass(session: CheckSession, input: PassInput): Promise<PassResult> {
  const files = input.tracked?.length ?? session.index.paths.length;
  const step = session.progress.step('hfs', 'structure', files);
  // The children say nothing until they have ended; the tick keeps the running line of the step alive.
  const alive = setInterval(() => step.tick(0, 0, 0), 5_000);
  try {
    const [judged, { contracts, findings: emitted }] = await Promise.all([judgeInChild(input), judgeContracts(input)]);
    const said = withWhy(emitted, readWhy(skillRoot, [...new Set(emitted.map((finding) => finding.code))])) as CheckFinding[];
    const findings = [...judged.findings, ...said].filter((finding) => (input.hfs ? input.unmade !== 'generated code' || finding.code !== WIRE_GENERATED : SECRET_CODES.has(finding.code)));
    const counts = summarize(findings);
    const report = (family: FamilyId, own: readonly CheckFinding[]): void => session.report({ family, reason: 'every file is judged, nothing is kept', checked: files, reused: 0, findings: own.length });
    if (input.hfs) report('hfs', findings.filter((finding) => !SECRET_CODES.has(finding.code)));
    if (input.secrets) report('secrets', findings.filter((finding) => SECRET_CODES.has(finding.code)));
    step.tick(files, 0, files);
    return { result: { ...judged, findings, counts, ok: counts.error === 0, ...(contracts === null ? {} : { contracts }) }, skipped: contracts?.status === 'skipped' ? ['contract-emit'] : [] };
  } finally {
    clearInterval(alive);
    step.end();
  }
}
