// The child process of the structure rules (structure-judge.mts): reads its job, judges and writes the answer as JSON.
import fs from 'node:fs';
import { judgeJob, type StructureAnswer, type StructureJob } from './structure-judge.mjs';

const job = JSON.parse(fs.readFileSync(process.argv[2] as string, 'utf8')) as StructureJob;
let answer: StructureAnswer;
try { answer = await judgeJob(job); } catch (error) {
  const { message, code } = (error ?? {}) as { message?: unknown; code?: unknown };
  answer = { error: { message: String(message ?? error), ...(typeof code === 'string' ? { code } : {}) } };
}
fs.writeFileSync(job.answer, JSON.stringify(answer));
