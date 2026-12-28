// The cases of the back-end canon rules that moved to the HFS machine, each judged by the mold check that replaced the rule.
// `mold-cases/<rule>.json` holds them: a file of the canon's typed fixture repository, its code, and the findings (line, message)
// the canon rule reported. A case is typed as the canon typed it: the fixture's tsconfig with the one file overlaid.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import type { CompilerHost, CompilerOptions, Program, SourceFile } from 'typescript';
import { openHfs } from '../../runtime/scripts/hfs/slots.mjs';
import { runMolds, type Mold } from '../../runtime/scripts/hfs/architecture/mold-core.mjs';
import { selectMolds } from '../../runtime/scripts/hfs/architecture/mold-sources.mjs';
import { CORE_MOLDS } from '../../runtime/scripts/hfs/architecture/mold-core-checks.mjs';
import { appDeclaration } from './hfs-arch-fixture.mjs';

const ts: typeof import('typescript') = createRequire(import.meta.url)('typescript');
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TYPED_ROOT = path.resolve(HERE, '../../../eslint-canon-be/fixtures/typed');

const BASE = {
  apps: [{ name: 'api', kind: 'api' }, { name: 'cli', kind: 'cli' }],
  connections: [{ name: 'core', envPrefix: 'CORE_DB', owner: 'api', isolation: 'database' }],
};

export interface MoldCase {
  file: string;
  code: string;
  /** Other files of the case, overlaid on the fixture beside the judged one. */
  files?: Record<string, string>;
  /** Fields of the be side that differ from the fixture app. */
  declaration?: Record<string, unknown>;
  findings: { line: number; message: string }[];
}

const toPosix = (file: string): string => file.replaceAll('\\', '/');
const parsed = new Map<string, SourceFile>();
let options: CompilerOptions | null = null;
let base: CompilerHost | null = null;

const optionsOf = (): CompilerOptions => {
  if (options) return options;
  const config = ts.readConfigFile(path.join(TYPED_ROOT, 'tsconfig.json'), ts.sys.readFile);
  options = ts.parseJsonConfigFileContent(config.config, ts.sys, TYPED_ROOT).options;
  return options;
};

function programOf(files: Readonly<Record<string, string>>): Program {
  const compiler = optionsOf();
  base ??= ts.createCompilerHost(compiler, true);
  const key = (file: string): string => toPosix(path.resolve(file)).toLowerCase();
  const overlay = new Map(Object.entries(files).map(([rel, code]) => [key(path.join(TYPED_ROOT, rel)), code]));
  const inside = (directory: string): boolean => [...overlay.keys()].some((file) => file.startsWith(`${key(directory)}/`));
  const host: CompilerHost = {
    ...base,
    fileExists: (file) => overlay.has(key(file)) || base!.fileExists(file),
    readFile: (file) => overlay.get(key(file)) ?? base!.readFile(file),
    directoryExists: (directory) => inside(directory) || base!.directoryExists!(directory),
    getSourceFile: (file, language, onError, fresh) => {
      const code = overlay.get(key(file));
      if (code !== undefined) return ts.createSourceFile(file, code, language, true);
      let kept = parsed.get(file);
      if (!kept) {
        kept = base!.getSourceFile(file, language, onError, fresh);
        if (kept) parsed.set(file, kept);
      }
      return kept;
    },
  };
  return ts.createProgram(['anchor.ts', ...Object.keys(files)].map((file) => path.join(TYPED_ROOT, file)), compiler, host);
}

/** The findings of one mold on the file of one case. */
export function judgeCase(mold: Mold, item: MoldCase): { line: number; message: string }[] {
  const hfs = openHfs({ declaration: appDeclaration('be', { ...BASE, ...item.declaration }), side: 'be' });
  const config = { root: TYPED_ROOT, packageRoot: TYPED_ROOT, kinds: ['backend'], projects: ['tsconfig.json'], hfs } as unknown as Parameters<typeof runMolds>[0];
  const program = programOf({ ...item.files, [item.file]: item.code });
  const context = { ts, programs: [program] } as unknown as Parameters<typeof runMolds>[1];
  // The case's files are on no disk: they are named to the run, as a selected run names its files.
  selectMolds(context, { judged: [item.file, ...Object.keys(item.files ?? {})], source: (rel) => program.getSourceFile(path.join(TYPED_ROOT, rel)) as SourceFile, program: () => program });
  return (runMolds(config, context, [mold]).get(mold.id) ?? []).filter((found) => found.path === item.file)
    .map((found) => ({ line: found.line ?? 0, message: found.message }));
}

const ordered = (items: { line: number; message: string }[]) => [...items].sort((a, b) => a.line - b.line || a.message.localeCompare(b.message));

export const casesOf = (rule: string): MoldCase[] => JSON.parse(fs.readFileSync(path.join(HERE, '../../src/helpers/mold-cases', `${rule}.json`), 'utf8')) as MoldCase[];

/** Every case of a rule: an invalid one is found with its lines and messages, a valid one is silent. */
export function assertMoldCases(rule: string): void {
  const mold = CORE_MOLDS.find((entry) => entry.id === rule);
  assert.ok(mold, `${rule} is a mold of the machine`);
  const cases = casesOf(rule);
  assert.ok(cases.some((item) => item.findings.length) && cases.some((item) => !item.findings.length), `${rule} has red and silent cases`);
  const wrong = cases.flatMap((item) => {
    const found = ordered(judgeCase(mold, item));
    const wanted = ordered(item.findings);
    return JSON.stringify(found) === JSON.stringify(wanted) ? [] : [{ file: item.file, code: item.code, wanted, found }];
  });
  assert.deepEqual(wrong, []);
}
