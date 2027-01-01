// hfs-threads.mts - the structure pass over several threads of its one process (hfs-worker.mts): the molds and the rules of each side are parts that need nothing of each other. The
// threads share the texts of the tree and what its sources were read for, so a file is read and parsed once, by the thread that comes to it first.
import os from 'node:os';
import { Worker } from 'node:worker_threads';
import { checkMolds, checkScope, type CheckFinding, type Harness } from '../runtime/scripts/hfs/check/check-structure.mjs';
import type { Side } from '../runtime/scripts/hfs/slot/slot-manifest-shape.mjs';
import type { Judgement } from '../runtime/scripts/hfs/tree/judge.mjs';
import { SourceReading, withReading, type SharedReading } from '../runtime/scripts/hfs/tree/source-reading.mjs';
import { managedFindings } from '../managed/managed.mjs';
import type { Presets } from '../managed/index.mjs';
import { withoutBootProof } from '../runtime/scripts/hfs/rules/be/boot-proof.mjs';
import { TreeTexts, withTexts, type SharedTexts } from '../runtime/scripts/lib/tree-texts.mjs';

/** One part of the pass: the managed files, the molds of a side, or the rules over its files. */
export type Part = { readonly is: 'managed' } | { readonly is: 'molds' | 'scope'; readonly side: Side };
type Judged = { readonly molds: Judgement } | { readonly findings: CheckFinding[] };

/** What a thread is handed. */
export interface ThreadJob {
  readonly repoRoot: string;
  readonly harness: Harness | undefined;
  readonly presets: Presets | undefined;
  /** The files the managed rules judge. */
  readonly tracked: readonly string[];
  readonly texts: SharedTexts;
  readonly reading: SharedReading;
  readonly parts: readonly Part[];
  /** The part no thread has taken yet: each takes the next until none is left. */
  readonly next: Int32Array<SharedArrayBuffer>;
}
/** What a thread says of a part: what it judged, or the error the rules threw. */
type Said = { readonly part: number } & (Judged | { readonly error: { readonly message: string; readonly code?: string | undefined } });

/** A thread holds its own compiler and the tree of its side. */
const THREAD_MB = 400;
/** One for the molds of each side. The molds of the larger side take as long as the rest does on the other thread and this one, so a third would hold memory and end nothing sooner. */
const MOST_THREADS = 2;
/** One core stays for the process itself, which judges the root. */
export const rulesThreads = (parts: number, cores: number = os.availableParallelism(), freeMb: number = os.freemem() / 2 ** 20): number => Math.max(0, Math.min(parts, MOST_THREADS, cores - 1, Math.floor(freeMb / THREAD_MB) - 1));

/** The molds first, which take longest, and the managed files last; none for an app without a side, whose pass is not split. */
export const partsOf = (sides: readonly Side[]): Part[] => (sides.length === 0 ? [] : [...(['molds', 'scope'] as const).flatMap((is) => sides.map((side) => ({ is, side }))), { is: 'managed' }]);

const judge = async ({ repoRoot, harness, presets, tracked, texts }: ThreadJob, part: Part): Promise<Judged> => {
  if (part.is === 'managed') return { findings: await managedFindings({ repoRoot, tracked, presets }) as CheckFinding[] };
  const { is, side } = part;
  return withoutBootProof(() => (is === 'molds' ? { molds: checkMolds(repoRoot, side) } : { findings: checkScope({ repoRoot, harness, scope: side, tracked: [...texts.files] }) }));
};

/** Takes parts until none is left and says each as it is judged. */
const takeParts = async (job: ThreadJob, say: (said: Said) => void): Promise<void> => {
  for (let at = Atomics.add(job.next, 0, 1); at < job.parts.length; at = Atomics.add(job.next, 0, 1)) {
    try { say({ part: at, ...await judge(job, job.parts[at] as Part) }); } catch (error) {
      const { message, code } = (error ?? {}) as { message?: unknown; code?: unknown };
      say({ part: at, error: { message: String(message ?? error), ...(typeof code === 'string' ? { code } : {}) } });
    }
  }
};

/** The thread's half. */
export const judgeParts = (job: ThreadJob, say: (said: Said) => void): Promise<void> => withTexts(new TreeTexts(job.texts), () => withReading(new SourceReading(job.reading), () => takeParts(job, say)));

const WORKER = new URL('./hfs-worker.mjs', import.meta.url);

/** One thread until it has ended; one that dies ends the pass, so nothing is answered for a part nobody judged. */
const inThread = (job: ThreadJob, hear: (said: Said) => void): { thread: Worker; done: Promise<void> } => {
  const thread = new Worker(WORKER, { workerData: job });
  const done = new Promise<void>((resolve, reject) => {
    thread.on('message', hear);
    thread.once('error', reject);
    thread.once('exit', (code) => { if (code === 0) resolve(); else reject(new Error(`a thread of the structure pass ended with ${String(code)}`)); });
  });
  return { thread, done };
};

/** What the threads judged, and what this one did meanwhile. */
export interface JudgedApart { readonly root: CheckFinding[]; readonly managed: CheckFinding[]; readonly molds: ReadonlyMap<Side, Judgement>; readonly scopes: ReadonlyMap<Side, CheckFinding[]> }

/** Judges the parts on `threads` threads while `root` runs on this one, which then takes what is left of them. The texts and the reading of the run are this thread's already. */
export async function judgeApart(job: Omit<ThreadJob, 'next'>, threads: number, root: () => CheckFinding[]): Promise<JudgedApart> {
  const answers = new Map<number, Said>();
  const shared: ThreadJob = { ...job, next: new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT)) };
  const hear = (said: Said): void => { answers.set(said.part, said); };
  const running = Array.from({ length: threads }, () => inThread(shared, hear));
  const all = Promise.all(running.map(({ done }) => done));
  // The rules of this thread hold it until they are done: a thread that failed meanwhile is heard afterwards.
  all.catch(() => {});
  try {
    const own = root();
    await takeParts(shared, hear);
    await all;
    const molds = new Map<Side, Judgement>(), scopes = new Map<Side, CheckFinding[]>();
    let managed: CheckFinding[] = [];
    for (const [at, part] of job.parts.entries()) {
      const said = answers.get(at);
      if (said === undefined) throw new Error('a part of the structure pass was not judged');
      if ('error' in said) throw Object.assign(new Error(said.error.message), said.error.code === undefined ? {} : { code: said.error.code });
      if (part.is === 'managed') managed = 'findings' in said ? said.findings : [];
      else if ('molds' in said) molds.set(part.side, said.molds); else scopes.set(part.side, said.findings);
    }
    return { root: own, managed, molds, scopes };
  } finally { await Promise.all(running.map(({ thread }) => thread.terminate())); }
}
