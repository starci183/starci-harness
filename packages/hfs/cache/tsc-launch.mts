// tsc-launch.mts - run the app's compiler and record paths it tried before settling on the source named by --listFiles.
// Hide build artifacts (runtime/scripts/hfs/program-artifacts.mts) so the program is the one a clean checkout builds. It is TypeScript's own command line
// (`executeCommandLine` of the app's typescript, the same code the bin runs), over a system whose directory listing leaves the hidden files out; the
// tsconfig is read where it lies, so `extends`, `${configDir}`, the type roots and every relative option resolve exactly as under the bin.
// argv: <typescript module> <JSON file of the absolute paths to hide> [--diagnostics-only] <tsc arguments...>
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type * as TypeScript from 'typescript';
import { isEmptyInstall } from './packages-in.mjs';
import { directoryDigest, entryDigest } from './tsc-resolution.mjs';

import { comparable, checkSources } from './source-program.mjs';

const [typescript, hiddenFile, ...args] = process.argv.slice(2);
if (typescript === undefined || hiddenFile === undefined) {
  process.stderr.write('tsc-launch: usage: tsc-launch <typescript module> <hidden.json> <tsc arguments...>\n');
  process.exit(2);
}
const ts = createRequire(import.meta.url)(typescript) as typeof TypeScript & { executeCommandLine(system: TypeScript.System, cb: (program: unknown) => void, args: readonly string[]): void };
const hidden = new Set((JSON.parse(fs.readFileSync(hiddenFile, 'utf8')) as string[]).map(comparable));
const resolution = new Map<string, string>();
const note = (file: string, value: string, directory = false): void => {
  const relative = path.relative(process.cwd(), file).split(path.sep).join('/');
  if (relative && relative !== '..' && !relative.startsWith('../') && !path.isAbsolute(relative)) resolution.set(directory ? relative + '/' : relative, value);
};
const remember = (file: string, found: boolean, directory = false): boolean => {
  if (!found) note(file, 'missing', directory);
  return found;
};
// A local file diagnostic never produces a reusable verdict, so it needs no resolution trace.
const record = args[0] !== '--diagnostics-only';
if (!record) args.shift();
else process.once('exit', () => fs.writeFileSync(hiddenFile, JSON.stringify(Object.fromEntries([...resolution.keys()].sort().map((key) => [key, resolution.get(key)])))));
/** An empty `node_modules` folder is told as missing, so the compiler asks for no package inside it: what it asks is then the same in every worktree. */
const folders = new Map<string, boolean>();
const holds = (folder: string): boolean => {
  const known = folders.get(folder) ?? (ts.sys.directoryExists(folder) && !isEmptyInstall(folder));
  folders.set(folder, known);
  return known;
};
const probes: Partial<TypeScript.System> = record ? {
  readFile: (file, encoding) => {
    const text = ts.sys.readFile(file, encoding);
    if (path.basename(file) === 'package.json') note(file, text === undefined ? 'missing' : entryDigest(text));
    return text;
  },
  fileExists: (file) => remember(file, ts.sys.fileExists(file)),
  directoryExists: (folder) => remember(folder, holds(folder), true),
  getDirectories: (folder) => {
    const names = ts.sys.getDirectories(folder);
    note(folder, directoryDigest(names), true);
    return names;
  },
} : {};
const system: TypeScript.System = {
  ...ts.sys,
  args,
  ...probes,
  readDirectory: (...input) => ts.sys.readDirectory(...input).filter((file) => !hidden.has(comparable(file))),
};
const selection = path.join(path.dirname(hiddenFile), 'selected.json');
if (!record && args[0] === '-p' && args[1] && fs.existsSync(selection)) {
  const report = checkSources(ts, system, args[1], selection);
  process.stdout.write(report.stdout);
  process.exitCode = report.status;
} else ts.executeCommandLine(system, () => undefined, args);
