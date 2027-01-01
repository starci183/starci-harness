// The child process of the structure pass (hfs-family.mts): reads its job, judges and writes the answer as JSON. A thread of it is this file again, handed the parts to take from (hfs-threads.mts).
import fs from 'node:fs';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { judgeRules, type RulesAnswer, type RulesJob } from './hfs-family.mjs';
import { judgeParts, type ThreadJob } from './hfs-threads.mjs';

if (isMainThread) {
  const { answer, input } = JSON.parse(fs.readFileSync(process.argv[2] as string, 'utf8')) as RulesJob;
  let said: RulesAnswer;
  try { said = { result: await judgeRules(input) }; } catch (error) {
    const { message, code } = (error ?? {}) as { message?: unknown; code?: unknown };
    said = { error: { message: String(message ?? error), ...(typeof code === 'string' ? { code } : {}) } };
  }
  fs.writeFileSync(answer, JSON.stringify(said));
} else await judgeParts(workerData as ThreadJob, (said) => { parentPort?.postMessage(said); });
