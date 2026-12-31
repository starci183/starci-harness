// structure-judge.mts - the rules of the structure step in a process of their own. They read every tracked file of the app and hold the text and the trees of what they judge, close
// to 1 GB on a large app and most of it outside the V8 heap, so a heap limit does not bound it. The process of the check hands a child (structure-judge-worker.mts) all the judge
// reads as plain data and takes back its answer: it alone opens the cache, decides what may be reused and writes the records.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTempDir } from '../runtime/scripts/api/fs/make-temp-dir.mjs';
import { completedNode, runHeavyNode } from '../runtime/scripts/api/node/run-node.mjs';
import { HFS_FOLDER, SECRETS_FOLDER, hasStableDeclaration, judgeStructure, rulesJudge, type JudgeInput, type PassResult, type StructureAnalyses } from './hfs-family.mjs';
import { hashFile } from './hash.mjs';
import { silentProgress } from './progress.mjs';
import { RecordSet } from './records.mjs';
import { sideAnswers, type SideAnswerEntry } from './side-analysis.mjs';
import type { SideKey } from './side-key.mjs';
import type { CacheRecord, CheckSession, FamilyDecision, FamilyReport } from './types.mjs';

/** What the child is handed on disk: the input, the analyses and what the judge asks of its session, and the file its answer goes to. */
export interface StructureJob {
  readonly answer: string;
  readonly root: string;
  readonly input: Pick<JudgeInput, 'repoRoot' | 'harness' | 'presets' | 'hfs' | 'secrets' | 'unmade'>;
  readonly nativeLint: readonly (readonly [string, readonly string[]])[] | null;
  /** What judges in the rules (`rulesJudge`): the process of the check has read most of that code already. */
  readonly rules: { readonly judge: string; readonly fileJudges: readonly (readonly [string, string])[] | null };
  readonly analyses: Pick<StructureAnalyses, 'tracked' | 'previous' | 'contracts' | 'contractFindings' | 'held' | 'checked' | 'reused' | 'skipped' | 'unfollowed'> & {
    readonly records: readonly CacheRecord[];
    readonly keys: readonly (readonly [string, SideKey])[];
    readonly sides: readonly (readonly [string, { readonly profile?: string | undefined }])[];
    readonly answers: readonly SideAnswerEntry[];
  };
  /** The indexed files and the hash each had when the run began, null for one the work tree does not hold. */
  readonly index: readonly (readonly [string, string | null])[];
  readonly decisions: { readonly hfs: FamilyDecision; readonly secrets: FamilyDecision };
  readonly secretRecords: readonly CacheRecord[];
}

/** What the judge came to, and what it asked its session to keep. */
interface Judged { readonly pass: PassResult; readonly replaced: readonly (readonly [string, readonly CacheRecord[]])[]; readonly reports: readonly FamilyReport[] }

/** What the child answers: what it judged, or the error the judge threw. */
export type StructureAnswer = Judged | { readonly error: { readonly message: string; readonly code?: string | undefined } };

const WORKER = fileURLToPath(new URL('./structure-judge-worker.mjs', import.meta.url));

/** The child's half: the judge over a session that is the plain data of the job. */
export async function judgeJob(job: StructureJob): Promise<Judged> {
  const hashes = new Map(job.index);
  const hashOf = (file: string): string | undefined => hashes.get(file) ?? undefined;
  const replaced = new Map<string, readonly CacheRecord[]>();
  const reports: FamilyReport[] = [];
  const session: CheckSession = {
    root: job.root,
    index: { paths: job.index.map(([file]) => file), hashOf },
    progress: silentProgress,
    decide: (family) => { if (family !== 'hfs' && family !== 'secrets') throw new Error(`the structure judge does not decide for ${family}`); return job.decisions[family]; },
    records: (folder) => { const held = replaced.get(folder) ?? ({ [HFS_FOLDER]: job.analyses.records, [SECRETS_FOLDER]: job.secretRecords })[folder]; if (held === undefined) throw new Error(`the structure judge does not read ${folder}`); return held; },
    replace: (folder, records) => void replaced.set(folder, records),
    unchanged: (paths, captured) => paths.every((file) => { const now = hashFile(path.join(job.root, file)); const taken = captured?.[file]; return taken === undefined ? now === hashOf(file) : (now ?? 'absent') === taken; }),
    report: (report) => void reports.push(report),
    flush: () => { throw new Error('the structure judge writes no cache'); },
  };
  const { analyses } = job;
  const pass = await judgeStructure(session, { ...job.input, nativeLint: job.nativeLint === null ? undefined : new Map(job.nativeLint.map(([side, rules]) => [side, new Set(rules)])), rules: { judge: job.rules.judge, ...(job.rules.fileJudges === null ? {} : { fileJudges: new Map(job.rules.fileJudges) }) } }, {
    ...analyses, records: new RecordSet(analyses.records), keys: new Map(analyses.keys), sides: new Map(analyses.sides), answers: sideAnswers(analyses.answers),
  });
  return { pass, replaced: [...replaced], reports };
}

/** Judges the structure in a child and gives the session its records and reports. */
export async function judgeStructureApart(session: CheckSession, input: Omit<JudgeInput, 'machine'>, analyses: StructureAnalyses): Promise<PassResult> {
  const folder = makeTempDir('hfs-structure-judge-');
  const step = session.progress.step('hfs', 'structure', analyses.tracked.length);
  // The child says nothing until it has ended; the tick keeps the running line of the step alive.
  const alive = setInterval(() => step.tick(0, 0, 0), 5_000);
  try {
    const answer = path.join(folder, 'answer.json');
    const file = path.join(folder, 'job.json');
    const { repoRoot, harness, presets, hfs, secrets, unmade, nativeLint } = input;
    const rules = rulesJudge(session);
    fs.writeFileSync(file, JSON.stringify({
      answer, root: session.root, input: { repoRoot, harness, presets, hfs, secrets, unmade }, nativeLint: nativeLint === undefined ? null : [...nativeLint].map(([side, rules]) => [side, [...rules]] as const),
      rules: { judge: rules.judge, fileJudges: rules.fileJudges === undefined ? null : [...rules.fileJudges] },
      analyses: { ...analyses, records: analyses.records.toArray(), keys: [...analyses.keys], sides: [...analyses.sides], answers: analyses.answers.entries },
      index: session.index.paths.map((one) => [one, session.index.hashOf(one) ?? null] as const), decisions: { hfs: session.decide('hfs'), secrets: session.decide('secrets') }, secretRecords: secrets ? session.records(SECRETS_FOLDER) : [],
    } satisfies StructureJob));
    const label = 'app check hfs rules';
    const ran = completedNode(await runHeavyNode(input.execute, { kind: 'tsc', cacheMode: 'no-cache', label, args: [WORKER, file], cwd: repoRoot, maxBuffer: 64 * 1024 * 1024 }), label);
    if (ran.status !== 0) throw Object.assign(new Error(`${label} did not complete (exit ${String(ran.status)}): ${ran.stderr.trim().split('\n').slice(-5).join(' | ')}`), { code: 'HFS_NODE_INCOMPLETE' });
    const judged = JSON.parse(fs.readFileSync(answer, 'utf8')) as StructureAnswer;
    if ('error' in judged) throw Object.assign(new Error(judged.error.message), judged.error.code === undefined ? {} : { code: judged.error.code });
    if (hasStableDeclaration(session)) for (const [name, records] of judged.replaced) session.replace(name, records);
    for (const report of judged.reports) session.report(report);
    step.tick(analyses.tracked.length, judged.reports[0]?.reused ?? 0, judged.reports[0]?.checked ?? 0);
    return judged.pass;
  } finally {
    clearInterval(alive);
    step.end();
    fs.rmSync(folder, { recursive: true, force: true });
  }
}
