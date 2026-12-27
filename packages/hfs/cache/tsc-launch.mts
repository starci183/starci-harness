// tsc-launch.mts - run the app's compiler and record paths it tried before settling on the source named by --listFiles.
// Hide build artifacts (runtime/scripts/hfs/program-artifacts.mts) so the program is the one a clean checkout builds. It is TypeScript's own command line
// (`executeCommandLine` of the app's typescript, the same code the bin runs), over a system whose directory listing leaves the hidden files out; the
// tsconfig is read where it lies, so `extends`, `${configDir}`, the type roots and every relative option resolve exactly as under the bin.
// argv: <typescript module> <JSON file of the absolute paths to hide> <tsc arguments...>
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type * as TypeScript from 'typescript';
import { directoryDigest, entryDigest } from './tsc-resolution.mjs';

const comparable = (file: string): string => {
  const resolved = path.resolve(file).split(path.sep).join('/');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
};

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
// TypeScript exits through sys.exit, including on a normal diagnostic.
process.once('exit', () => fs.writeFileSync(hiddenFile, JSON.stringify(Object.fromEntries([...resolution.keys()].sort().map((key) => [key, resolution.get(key)])))));
const system: TypeScript.System = {
  ...ts.sys,
  args,
  readFile: (file, encoding) => {
    const text = ts.sys.readFile(file, encoding);
    if (path.basename(file) === 'package.json') note(file, text === undefined ? 'missing' : entryDigest(text));
    return text;
  },
  fileExists: (file) => remember(file, ts.sys.fileExists(file)),
  directoryExists: (folder) => remember(folder, ts.sys.directoryExists(folder), true),
  getDirectories: (folder) => {
    const names = ts.sys.getDirectories(folder);
    note(folder, directoryDigest(names), true);
    return names;
  },
  readDirectory: (...input) => ts.sys.readDirectory(...input).filter((file) => !hidden.has(comparable(file))),
};
ts.executeCommandLine(system, () => undefined, args);
