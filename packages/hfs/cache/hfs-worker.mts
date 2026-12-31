// The child process of the structure pass (hfs-family.mts): reads its job, judges and writes the answer as JSON.
import fs from 'node:fs';
import { judgeRules, type RulesAnswer, type RulesJob } from './hfs-family.mjs';

const { answer, input } = JSON.parse(fs.readFileSync(process.argv[2] as string, 'utf8')) as RulesJob;
let said: RulesAnswer;
try { said = { result: await judgeRules(input) }; } catch (error) {
  const { message, code } = (error ?? {}) as { message?: unknown; code?: unknown };
  said = { error: { message: String(message ?? error), ...(typeof code === 'string' ? { code } : {}) } };
}
fs.writeFileSync(answer, JSON.stringify(said));
