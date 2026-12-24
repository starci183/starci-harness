// side-analysis.mts - the two analyses of the structure step that build the TypeScript program of a whole side: the architecture machine and the unused-symbol rule.
// Each runs in a node child of its own (side-analysis-worker.mts), handed to the CLI's runner as a `tsc`, so the process of the check holds no program and the host's one
// pool books what one takes. The step prepares every analysis its records do not hold, all at once, before its synchronous rules run and read the answers.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTempDir } from '../runtime/scripts/api/fs/make-temp-dir.mjs';
import { allChildren, completedNode, runHeavyNode, type HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';

/** One analysis of one side, as its child reads it: plain JSON, and a list of paths at most. */
export type SideAnalysis = { readonly side: string; readonly sideRoot: string } & (
  | { readonly step: 'machine' }
  | { readonly step: 'unused-symbol'; /** The tracked files of the side, side-relative. */ readonly files: readonly string[]; readonly profile?: string | undefined }
);

/** What a child is handed on disk: its analysis, and the file its answer goes to. */
export interface SideAnalysisJob { readonly analysis: SideAnalysis; readonly answer: string }

/** What a child answers: the value of its analysis, or the message of the error the analysis itself threw. */
export type SideAnalysisAnswer = { readonly value: unknown } | { readonly error: string };

/** The answers of the prepared analyses. `of` throws what the analysis threw. */
export interface SideAnswers { readonly entries: readonly SideAnswerEntry[]; of(step: SideAnalysis['step'], side: string): unknown }

/** One answer under the name of its analysis, `<step> <side>`: plain data, so the answers can be handed to another process. */
export type SideAnswerEntry = readonly [string, SideAnalysisAnswer];

const WORKER = fileURLToPath(new URL('./side-analysis-worker.mjs', import.meta.url));

async function analyse(execute: HeavyNodeRun | undefined, repoRoot: string, analysis: SideAnalysis): Promise<SideAnalysisAnswer> {
  const folder = makeTempDir('hfs-side-analysis-');
  try {
    const job = path.join(folder, 'job.json');
    const answer = path.join(folder, 'answer.json');
    fs.writeFileSync(job, JSON.stringify({ analysis, answer } satisfies SideAnalysisJob));
    const label = `app check hfs ${analysis.step} ${analysis.side}`;
    const ran = completedNode(await runHeavyNode(execute, { kind: 'tsc', cacheMode: 'no-cache', label, args: [WORKER, job], cwd: repoRoot, maxBuffer: 64 * 1024 * 1024 }), label);
    if (ran.status !== 0) throw Object.assign(new Error(`${label} did not complete (exit ${String(ran.status)}): ${ran.stderr.trim().split('\n').slice(-5).join(' | ')}`), { code: 'HFS_NODE_INCOMPLETE' });
    return JSON.parse(fs.readFileSync(answer, 'utf8')) as SideAnalysisAnswer;
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
}

/** Runs every analysis of the list, each in a child of its own, all handed over at once. */
export async function analyseSides(execute: HeavyNodeRun | undefined, repoRoot: string, analyses: readonly SideAnalysis[]): Promise<SideAnswers> {
  const answers = await allChildren(analyses.map((analysis) => () => analyse(execute, repoRoot, analysis)));
  return sideAnswers(analyses.map((analysis, at) => [`${analysis.step} ${analysis.side}`, answers[at] as SideAnalysisAnswer]));
}

/** The answers of `entries` as the rules read them. */
export function sideAnswers(entries: readonly SideAnswerEntry[]): SideAnswers {
  const bySide = new Map(entries);
  return {
    entries,
    of(step, side) {
      const answer = bySide.get(`${step} ${side}`);
      if (answer === undefined) throw new Error(`the ${step} analysis of ${side}/ was not prepared`);
      if ('error' in answer) throw new Error(answer.error);
      return answer.value;
    },
  };
}
