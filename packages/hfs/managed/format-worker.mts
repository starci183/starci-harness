// The child process of the format check (format.mts): reads its job, checks its files with the repository's own prettier, split over the threads the job names, and
// writes the answer as JSON. A thread is this file again, handed its share.
import fs from 'node:fs';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { checkBatch, loadPrettier, type FormatAnswer, type FormatJob } from './format.mjs';

async function judge(repoRoot: string, files: readonly string[]): Promise<FormatAnswer> {
  try { return { findings: await checkBatch({ repoRoot, files, prettier: loadPrettier(repoRoot) }) }; } catch (error) {
    const { message, code } = (error ?? {}) as { message?: unknown; code?: unknown };
    return { error: String(message ?? error), ...(typeof code === 'string' ? { code } : {}) };
  }
}

/** One thread over its share; a thread that dies ends the whole child, so nothing is answered for files nobody judged. */
const inThread = (repoRoot: string, files: readonly string[]): Promise<FormatAnswer> => new Promise((resolve, reject) => {
  const thread = new Worker(new URL(import.meta.url), { workerData: { repoRoot, files } });
  thread.once('message', resolve);
  thread.once('error', reject);
  thread.once('exit', (code) => { reject(new Error(`a format thread ended with ${String(code)} and no answer`)); });
});

if (isMainThread) {
  const { repoRoot, files, answer, threads } = JSON.parse(fs.readFileSync(process.argv[2] as string, 'utf8')) as FormatJob;
  // Dealt out one by one: folders of large files then land on every thread.
  const shares = Array.from({ length: threads }, (_, at) => files.filter((_file, index) => index % threads === at));
  const answers = await Promise.all(shares.map((share) => inThread(repoRoot, share)));
  const failed = answers.find((one) => 'error' in one);
  const result: FormatAnswer = failed ?? { findings: answers.flatMap((one) => ('findings' in one ? one.findings : [])) };
  fs.writeFileSync(answer, JSON.stringify(result));
} else {
  const { repoRoot, files } = workerData as Pick<FormatJob, 'repoRoot' | 'files'>;
  parentPort?.postMessage(await judge(repoRoot, files));
}
