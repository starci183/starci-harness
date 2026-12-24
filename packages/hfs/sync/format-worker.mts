// The child process of one part of the format check (format.mts): reads its job, checks its files with the repository's own prettier and writes the answer as JSON.
import fs from 'node:fs';
import { checkBatch, loadPrettier, type FormatAnswer, type FormatJob } from './format.mjs';

const { repoRoot, files, answer } = JSON.parse(fs.readFileSync(process.argv[2] as string, 'utf8')) as FormatJob;
let result: FormatAnswer;
try { result = { findings: await checkBatch({ repoRoot, files, prettier: loadPrettier(repoRoot) }) }; } catch (error) {
  const { message, code } = (error ?? {}) as { message?: unknown; code?: unknown };
  result = { error: String(message ?? error), ...(typeof code === 'string' ? { code } : {}) };
}
fs.writeFileSync(answer, JSON.stringify(result));
