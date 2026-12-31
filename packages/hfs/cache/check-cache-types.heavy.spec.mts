// The `types` step of `app check`: every program of the app through the native compiler, every run, nothing kept (contexts/work/lane.md).
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { checkTypesOfFiles, runTypesForApp } from './app-families.mjs';
import { createFakeSession } from './fake-session.mjs';
import { nativeTestNode } from '../test/fixtures/heavy-node.mts';
import { createProgramRun, distinctFindings, nativeCompiler, runTypesFamily, type ProgramRun } from './types-family.mjs';
import type { ProgramVerdict } from './types-worker.mjs';
import type { HeavyNodeRequest } from '../runtime/scripts/api/node/run-node.mjs';
import type { Finding } from './types.mjs';

const json = (value: unknown): string => `${JSON.stringify(value)}\n`;
const COMPILER = nativeCompiler(path.resolve(import.meta.dirname, '..'));
const CONFIG = json({ compilerOptions: { strict: true, noEmit: true, module: 'nodenext', target: 'es2023', lib: ['es2023'], types: [] }, include: ['src/**/*.ts'] });

const APP: Record<string, string> = {
  'package.json': json({ name: 'app', workspaces: ['fe/packages/*'] }),
  'be/tsconfig.json': CONFIG,
  'be/src/a.ts': 'export const a = 1;\n',
  'fe/packages/kit/package.json': json({ name: '@app/kit', type: 'module', main: './src/index.ts' }),
  'fe/packages/kit/tsconfig.json': CONFIG,
  'fe/packages/kit/src/index.ts': 'export const kit = 1;\n',
  'fe/packages/ui/package.json': json({ name: '@app/ui', type: 'module', main: './src/index.ts', dependencies: { '@app/kit': '0.0.0' } }),
  'fe/packages/ui/tsconfig.json': CONFIG,
  'fe/packages/ui/src/index.ts': 'export const ui = 1;\n',
};

function app(t: TestContext, changes: Record<string, string> = {}): { root: string; tracked: string[]; files: Record<string, string>; run: ProgramRun; asked: HeavyNodeRequest[] } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-types-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const files = { ...APP, ...changes };
  for (const [file, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); }
  const asked: HeavyNodeRequest[] = [];
  const run = createProgramRun({ appRoot: root, compiler: COMPILER, execute: (request) => { asked.push(request); return nativeTestNode(request); } });
  return { root, tracked: Object.keys(files).sort(), files, run, asked };
}

const places = (findings: readonly { path?: string | undefined; line?: number | undefined; message?: string | undefined }[]): string[] => findings.map((found) => `${String(found.path)}:${String(found.line)} ${/TS\d+/u.exec(String(found.message))?.[0] ?? ''}`);

test('every program is judged on every run: an error is found, stays while it stands and goes with its mend', async (t) => {
  const at = app(t, { 'be/src/b.ts': "import { a } from './a.js';\n\nexport const b: string = a;\n" });
  const check = async () => runTypesForApp(createFakeSession({ files: at.files, root: at.root }), { repoRoot: at.root, tracked: at.tracked, run: at.run });
  const first = await check();
  assert.deepEqual(first.result.ran, ['be', 'fe/packages/kit', 'fe/packages/ui']);
  assert.deepEqual(places(first.findings), ['be/src/b.ts:3 TS2322']);
  assert.deepEqual(first.findings.map((found) => [found.code, found.engine, found.level, found.column]), [['TS_DIAGNOSTIC', 'tsc', 'error', 14]]);
  const again = await check();
  assert.deepEqual(again.findings, first.findings);
  assert.equal(again.result.ran.length, 3, 'nothing was kept of the first run');
  fs.writeFileSync(path.join(at.root, 'be/src/a.ts'), "export const a = 'x';\n");
  assert.deepEqual((await check()).findings, []);
  assert.deepEqual([...new Set(at.asked.map((request) => request.kind))], ['tsc']);
  assert.ok(at.asked.some((request) => request.label === 'app check types fe/packages/ui' && request.workloadDir === path.join(at.root, 'fe/packages/ui')), 'every program has a memory record of its own in the pool');
  assert.deepEqual(fs.readdirSync(at.root).sort(), ['be', 'fe', 'package.json'], 'no build info and no record is left');
});

test('a finding names the root cause under it, a file that does not parse ends its program, and the settings are judged', async (t) => {
  const at = app(t, {
    'be/src/deep.ts': 'type Asked = { q: { r: number } };\nexport const take = (asked: Asked): Asked => asked;\nconst given = { q: { s: 1 } };\ntake(given);\n',
    'fe/packages/kit/src/index.ts': 'export const kit: = 1;\nexport const never: string = 1;\n',
    'fe/packages/ui/tsconfig.json': json({ compilerOptions: { strict: true, noEmit: true, nonsense: true }, include: ['src/**/*.ts'] }),
  });
  const be = await at.run({ name: 'be', tsconfig: 'be/tsconfig.json' });
  assert.match(be.findings[0]?.message ?? '', /not assignable[^\n]*\n(?:.*\n)*.*Property 'r' is missing/u);
  const kit = await at.run({ name: 'kit', tsconfig: 'fe/packages/kit/tsconfig.json' });
  assert.ok(kit.findings.length > 0);
  assert.ok(kit.findings.every((found) => found.line === 1), 'types are not judged in a program that does not parse');
  const ui = await at.run({ name: 'ui', tsconfig: 'fe/packages/ui/tsconfig.json' });
  assert.deepEqual(distinctFindings([ui]).map((found) => [found.path, found.rule]), [['fe/packages/ui/tsconfig.json', 'TS5023']]);
});

test('an exported type that cannot be named is found where the program declares its types, and nowhere else', async (t) => {
  const source = { 'be/src/a.ts': 'class Hidden { private x = 1; use(): number { return this.x; } }\nexport const made = class extends Hidden { private y = 2; use(): number { return this.y; } };\n' };
  const declares = app(t, { ...source, 'be/tsconfig.json': json({ compilerOptions: { ...(JSON.parse(CONFIG) as { compilerOptions: object }).compilerOptions, declaration: true }, include: ['src/**/*.ts'] }) });
  assert.deepEqual([...new Set((await declares.run({ name: 'be', tsconfig: 'be/tsconfig.json' })).findings.map((found) => found.rule))], ['TS4094']);
  assert.deepEqual((await app(t, source).run({ name: 'be', tsconfig: 'be/tsconfig.json' })).findings, []);
});

test('a build output is no root of a program, whatever the tsconfig includes', async (t) => {
  const at = app(t, { 'be/tsconfig.json': json({ compilerOptions: { strict: true, noEmit: true, types: [] }, include: ['**/*.ts'] }), 'be/dist/old.ts': 'export const old: string = 1;\n', '.gitignore': 'dist/\n' });
  execFileSync('git', ['init', '-q'], { cwd: at.root });
  const verdict = await at.run({ name: 'be', tsconfig: 'be/tsconfig.json' });
  assert.deepEqual(verdict, { files: 1, findings: [] });
});

test('named files are judged through every program that reads them, whole', async (t) => {
  const at = app(t, {
    'be/src/b.ts': "import { a } from './a.js';\nexport const b: string = a;\n",
    'fe/packages/ui/src/index.ts': 'export const ui: string = 1;\n',
  });
  const check = async (...files: string[]) => {
    at.asked.length = 0;
    const reasons: string[] = [];
    const checked = await checkTypesOfFiles({ repoRoot: at.root, tracked: at.tracked, files, run: at.run, explain: (reason) => { reasons.push(reason); } });
    return { found: places(checked.findings), programs: at.asked.map((request) => request.label.replace('app check types ', '')).sort(), checked: checked.checked, expanded: checked.expanded, reasons };
  };
  const one = await check('be/src/a.ts');
  assert.deepEqual([one.found, one.programs, one.expanded], [['be/src/b.ts:2 TS2322'], ['be'], ['be/tsconfig.json']], 'the change shows where its type is used');
  assert.deepEqual((await check('fe/packages/kit/src/index.ts')).programs, ['fe/packages/kit', 'fe/packages/ui'], 'a package is read by those whose manifest names it');
  assert.deepEqual((await check('package.json')).programs.length, 3);
  const none = await check('README.md');
  assert.deepEqual([none.checked, none.programs, none.reasons.length], [0, [], 1]);
});

const found = (at: string, line: number): Finding => ({ path: at, line, column: 1, rule: 'TS1', message: 'm' });

test('all programs are asked for at once, what two of them say of one file is told once, and a blocked one does not run', async () => {
  let running = 0, most = 0;
  const run: ProgramRun = async (program) => {
    running += 1;
    most = Math.max(most, running);
    await new Promise((resolve) => { setImmediate(resolve); });
    running -= 1;
    return { files: 1, findings: [found('shared.ts', 2), found(`${program.name}.ts`, 1)] } satisfies ProgramVerdict;
  };
  const programs = ['c', 'a', 'b', 'blocked'].map((name) => ({ name, tsconfig: `${name}/tsconfig.json` }));
  const session = createFakeSession({ files: {} });
  const result = await runTypesFamily({ session, programs, blocked: new Set(['blocked']), run });
  assert.equal(most, 3);
  assert.deepEqual(result.ran, ['c', 'a', 'b']);
  assert.deepEqual(result.findings.map((each) => each.path), ['a.ts', 'b.ts', 'c.ts', 'shared.ts']);
  assert.equal(session.replaced.size, 0, 'the step records nothing');
  assert.equal(distinctFindings([]).length, 0);
});

test('a compiler that dies, prints no verdict or is not installed is no pass', async (t) => {
  const program = { name: 'be', tsconfig: 'be/tsconfig.json' };
  for (const [status, stdout] of [[1, ''], [0, 'half'], [0, '{}'], [2, json({ files: 1, findings: [] })]] as const) {
    const run = createProgramRun({ appRoot: os.tmpdir(), compiler: COMPILER, execute: () => Promise.resolve({ status, signal: null, stdout, stderr: 'boom' }) });
    await assert.rejects(run(program), /no verdict for be\/tsconfig\.json.*boom/u);
  }
  assert.throws(() => nativeCompiler(app(t).root), /@typescript\/native is not installed/u);
});
