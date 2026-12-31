// eslint-list.cts - ESLint over a list of files in one process, through the app's own install (the Node API of the ESLint the working directory resolves).
//
// The list comes in a JSON file named by the one argument, since a few hundred long paths outgrow the Windows command line: `{ files, fix }`, or `{ texts }`
// ({ file, text } each) to judge a text as that file, which the lint ratchet asks of the base and of the current version of a touched file. The answer on
// stdout is the list of result objects of `--format json`, with the fields a finding is made of and no source text; the exit code is that of ESLint's
// command line: 0 clean, 1 with findings, 2 when the run could not complete (the message is on stderr).
const fs = require('node:fs') as typeof import('node:fs');
const path = require('node:path') as typeof import('node:path');
const { createRequire } = require('node:module') as typeof import('node:module');

interface Job { files?: string[]; fix?: boolean; texts?: { file: string; text: string }[] }
interface Message { ruleId: string | null; message: string; line?: number; column?: number; endLine?: number; endColumn?: number; severity: number; fatal?: boolean }
interface Result { filePath: string; errorCount: number; warningCount: number; messages: Message[]; suppressedMessages?: Message[] }
interface Eslint { lintFiles(files: string[]): Promise<Result[]>; lintText(code: string, options: { filePath: string }): Promise<Result[]> }
interface EslintApi { ESLint: { new (options: { cwd: string; fix: boolean; globInputPaths: false }): Eslint; outputFixes(results: Result[]): Promise<void> } }

const slimMessage = ({ ruleId, message, line, column, endLine, endColumn, severity, fatal }: Message): object => ({ ruleId, message, line, column, endLine, endColumn, severity, ...(fatal === true ? { fatal } : {}) });
const slimResult = ({ filePath, errorCount, warningCount, messages, suppressedMessages }: Result): object => ({
  filePath, errorCount, warningCount, messages: messages.map(slimMessage), suppressedMessages: (suppressedMessages ?? []).map(slimMessage),
});

async function main(): Promise<number> {
  const { files = [], fix = false, texts } = JSON.parse(fs.readFileSync(String(process.argv[2]), 'utf8')) as Job;
  const cwd = process.cwd();
  const { ESLint } = createRequire(path.join(cwd, 'package.json'))('eslint') as EslintApi;
  const eslint = new ESLint({ cwd, fix, globInputPaths: false });
  const results: Result[] = [];
  if (texts === undefined) results.push(...await eslint.lintFiles(files));
  else for (const { file, text } of texts) results.push(...await eslint.lintText(text, { filePath: path.resolve(cwd, file) }));
  if (fix) await ESLint.outputFixes(results);
  process.stdout.write(JSON.stringify(results.map(slimResult)));
  return results.some((result) => result.errorCount > 0 || result.warningCount > 0) ? 1 : 0;
}

main().then(
  (code) => { process.exitCode = code; },
  (error: unknown) => {
    process.stderr.write(`${String((error as Error | undefined)?.stack ?? error)}\n`);
    process.exitCode = 2;
  },
);
