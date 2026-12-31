// The types step builds the workspace packages that programs resolve through a build output before it runs `tsc` (contexts/work/lane.md):
// a fresh tree holds no dist, so a program that imports one would report every import. The key of such a program changes with the package's tracked sources.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import childProcess, { execFileSync } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { e2eInAutomaticGate } from '../runtime/scripts/hfs/architecture/automatic-gates.mjs';
import { runTypesForApp } from './app-families.mjs';
import { prepareFindings, prepareInputs } from './prepare.mjs';
import { buildPackages, builtPackagesOf, programsWithBuiltReads, TYPES_PACKAGE_BUILD_FAILED } from './built-packages.mjs';
import { generatedInputs, TYPES_CODEGEN_FAILED } from './codegen.mjs';
import { createFakeSession } from './fake-session.mjs';
import type { CommandRun } from './steps.mjs';
import type { CheckSession } from './types.mjs';
import { programKey, type TypesProgram } from './types-family.mjs';

const json = (value: unknown): string => `${JSON.stringify(value)}\n`;
const built = (name: string, extra: Record<string, unknown> = {}): string => json({ name, version: '0.0.0', exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } }, scripts: { build: 'tsc' }, ...extra });

/** An app on disk: a root with workspaces, `ui` and `i18n` built into dist, `tracked` exporting tracked source, `web` importing ui, `be` importing nothing built. */
function app(): { root: string; files: Record<string, string>; tracked: string[] } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'built-packages-'));
  const files: Record<string, string> = {
    'package.json': json({ name: 'app', workspaces: ['fe/apps/*', 'fe/packages/*'] }),
    'package-lock.json': '{}\n',
    'fe/packages/ui/package.json': built('@app/ui', { dependencies: { '@app/i18n': '0.0.0' } }),
    'fe/packages/ui/src/index.ts': 'export const ui = 1;\n',
    'fe/packages/ui/tsconfig.json': '{}\n',
    'fe/packages/i18n/package.json': built('@app/i18n'),
    'fe/packages/i18n/src/index.ts': 'export const t = 1;\n',
    'fe/packages/i18n/tsconfig.json': '{}\n',
    'fe/packages/tracked/package.json': json({ name: '@app/tracked', main: './index.ts', exports: './index.ts' }),
    'fe/packages/tracked/index.ts': 'export const x = 1;\n',
    'fe/apps/web/package.json': json({ name: '@app/web', dependencies: { '@app/ui': '0.0.0' } }),
    'fe/apps/web/tsconfig.json': '{}\n',
    'fe/apps/web/src/page.ts': "import { ui } from '@app/ui';\n",
    'be/tsconfig.json': '{}\n',
    'be/src/a.ts': 'export const a = 1;\n',
  };
  for (const [file, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); }
  return { root, files, tracked: Object.keys(files).sort() };
}

/** A command port that "builds" a package by writing its dist, and records the folders it was asked for. */
function builder(root: string, order: string[], fail: ReadonlySet<string> = new Set()): CommandRun {
  return async (request) => {
    assert.deepEqual(request.argv, ['npm', 'run', 'build']);
    const dir = path.relative(root, request.cwd).split(path.sep).join('/');
    order.push(dir);
    if (fail.has(dir)) return { status: 1, stdout: '', stderr: `error TS2307: boom in ${dir}\n` };
    fs.mkdirSync(path.join(root, dir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(root, dir, 'dist', 'index.js'), '');
    fs.writeFileSync(path.join(root, dir, 'dist', 'index.d.ts'), '');
    return { status: 0, stdout: '', stderr: '' };
  };
}

const BE: TypesProgram = { name: 'be', tsconfig: 'be/tsconfig.json', reads: ['be'] };
const WEB: TypesProgram = { name: 'fe/apps/web', tsconfig: 'fe/apps/web/tsconfig.json', reads: ['fe/apps/web'] };

test('a package that exports a build output is found, dependencies first; one that exports tracked source is not', () => {
  const { root, tracked } = app();
  const found = builtPackagesOf(root, tracked);
  assert.deepEqual(found.map((pkg) => pkg.name), ['@app/i18n', '@app/ui']);
  assert.deepEqual(found[1]?.needs, ['@app/i18n']);
  assert.deepEqual(found[1]?.outputs, ['fe/packages/ui/dist/index.d.ts', 'fe/packages/ui/dist/index.js']);
});

test('workspace preparation rejects manual suites before spawning npm and ignores dormant builds of source-only packages', async () => {
  for (const hook of ['prebuild', 'build', 'postbuild']) {
    const { root, files, tracked } = app();
    const ui = 'fe/packages/ui/package.json';
    const source = 'fe/packages/tracked/package.json';
    files[ui] = built('@app/ui', { scripts: { build: 'tsc', [hook]: 'npm run qa', qa: 'starci test integration' } });
    files[source] = json({ name: '@app/tracked', main: './index.ts', scripts: { build: 'starci test contract' } });
    for (const file of [ui, source]) fs.writeFileSync(path.join(root, file), files[file] as string);
    const findings: string[] = [];
    const order: string[] = [];
    const result = await buildPackages({ repoRoot: root, built: builtPackagesOf(root, tracked),
      env: {}, run: builder(root, order) });
    assert.deepEqual(order, ['fe/packages/i18n'], hook);
    assert.equal(result.failed.length, 1);
    assert.match(result.failed[0]?.message ?? '', /HFS_E2E_IN_AUTOMATIC_GATE/u);
    e2eInAutomaticGate({ root, tree: { files: () => tracked, hasFile: file => tracked.includes(file) }, jestConfig: null, finding: (_, file) => findings.push(file) });
    assert.deepEqual(findings, [ui], hook);
  }
});

test('the key of a program that depends on a built package changes with that package source, and no other program key does', () => {
  const { root, files, tracked } = app();
  const [be, web] = programsWithBuiltReads([BE, WEB], builtPackagesOf(root, tracked), root) as [TypesProgram, TypesProgram];
  assert.deepEqual(be.reads, ['be']);
  assert.deepEqual(web.reads, ['fe/apps/web', 'fe/packages/ui', 'fe/packages/i18n'], 'web reads ui and, through it, i18n');
  const before = createFakeSession({ files });
  const after = createFakeSession({ files: { ...files, 'fe/packages/i18n/src/index.ts': 'export const t = 2;\n' } });
  assert.notEqual(programKey(web, before), programKey(web, after));
  assert.equal(programKey(be, before), programKey(be, after));
  assert.equal(programKey(WEB, before), programKey(WEB, after), 'without the built reads the change would not re-key the program: the hole this closes');
});

test('a prepared workspace body only reruns source readers while a changed declaration reaches its consumer', async () => {
  const { root, files, tracked } = app();
  const source = 'fe/packages/i18n/src/index.ts';
  const declaration = 'fe/packages/i18n/dist/index.d.ts';
  const config = 'fe/packages/i18n/tsconfig.json';
  const write = (file: string, text: string): void => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
    if (tracked.includes(file)) files[file] = text;
  };
  write(declaration, 'export declare const t: number;\n');
  const env = { STARCI_CACHE_HOME: path.join(root, '.home') };
  const prepared = await prepareInputs({ repoRoot: root, tracked, env, run: builder(root, []) });
  let previous: ReturnType<typeof createFakeSession> | undefined;
  const run = async (ready = true) => {
    const session = createFakeSession({ files, root, records: Object.fromEntries(previous?.replaced ?? []) });
    const { result } = await runTypesForApp(session, {
      repoRoot: root, tracked, env, ...(ready ? { prepared } : {}),
      tsc: (program) => ({
        status: 0, output: '',
        files: [path.join(root, program.name === 'fe/apps/web' ? declaration : program.name === 'be' ? 'be/tsconfig.json' : source)],
      }),
    });
    previous = session;
    assert.deepEqual(result.incomplete, []);
    return result.ran;
  };
  assert.ok((await run()).includes('fe/apps/web'));
  assert.deepEqual(await run(), []);
  write(source, 'export const t = 2;\n');
  assert.deepEqual(await run(), ['fe/packages/i18n', 'fe/packages/ui']);
  write(declaration, 'export declare const t: string;\n');
  assert.deepEqual(await run(), ['fe/apps/web']);
  write(config, '{"compilerOptions":{"strict":true}}\n');
  assert.ok((await run()).includes('fe/apps/web'));
  await run(false);
  write(source, 'export const t = 3;\n');
  assert.ok((await run(false)).includes('fe/apps/web'));
});

test('buildPackages builds every package on every run, each once those it needs are built and beside the others', async () => {
  const { root, files, tracked } = app();
  files['fe/packages/icons/package.json'] = built('@app/icons');
  fs.mkdirSync(path.join(root, 'fe/packages/icons'), { recursive: true });
  fs.writeFileSync(path.join(root, 'fe/packages/icons/package.json'), files['fe/packages/icons/package.json']);
  const found = builtPackagesOf(root, [...tracked, 'fe/packages/icons/package.json'].sort());
  const order: string[] = [], started: string[] = [];
  const build = builder(root, order);
  const run: CommandRun = async (request) => {
    started.push(path.basename(request.cwd));
    // i18n ends only once the package that needs nothing of it has started.
    while (request.cwd.endsWith('i18n') && !started.includes('icons')) await new Promise<void>((resolve) => setImmediate(resolve));
    return build(request);
  };
  for (const _ of [1, 2]) {
    order.length = 0;
    started.length = 0;
    const result = await buildPackages({ repoRoot: root, built: found, env: {}, run });
    assert.deepEqual([...result.built].sort(), ['@app/i18n', '@app/icons', '@app/ui'], 'an unchanged package too');
    assert.ok(order.indexOf('fe/packages/i18n') < started.length && started.indexOf('ui') > started.indexOf('i18n') && order.at(-1) === 'fe/packages/ui', `${started.join(' ')} | ${order.join(' ')}`);
  }
});

test('two packages that need each other are built in the order of their folders', async () => {
  const { root, files, tracked } = app();
  const ui = 'fe/packages/i18n/package.json';
  files[ui] = built('@app/i18n', { dependencies: { '@app/ui': '0.0.0' } });
  fs.writeFileSync(path.join(root, ui), files[ui]);
  const order: string[] = [];
  const result = await buildPackages({ repoRoot: root, built: builtPackagesOf(root, tracked), env: {}, run: builder(root, order) });
  assert.deepEqual(result.failed, []);
  assert.equal(order.length, 2);
});

/** The types step after the `prepare` step, as the plan of the check runs them, and what each of the two found. */
const typesAfterPrepare = async (session: CheckSession, { run, ...input }: Omit<Parameters<typeof runTypesForApp>[1], 'prepared'> & { readonly run: CommandRun }): Promise<Awaited<ReturnType<typeof runTypesForApp>> & { readonly failed: ReturnType<typeof prepareFindings> }> => {
  const prepared = await prepareInputs({ repoRoot: input.repoRoot, tracked: input.tracked, env: input.env, run });
  return { ...await runTypesForApp(session, { ...input, prepared }), failed: prepareFindings(prepared) };
};

test('a failed package build is one coded failure, its dependents are not built and the programs that read it do not run', async () => {
  const { root, files, tracked } = app();
  const order: string[] = [];
  const ran: string[] = [];
  const outcome = await typesAfterPrepare(createFakeSession({ files }), {
    repoRoot: root, tracked, env: { STARCI_CACHE_HOME: path.join(root, '.home') }, run: builder(root, order, new Set(['fe/packages/i18n'])),
    tsc: (program) => { ran.push(program.name); return { status: 0, output: '', files: ['node_modules/typescript/lib/lib.d.ts'] }; },
  });
  assert.deepEqual(order, ['fe/packages/i18n'], 'ui depends on the failed i18n and is not built');
  assert.deepEqual(outcome.failed.map((found) => [found.code, found.path]), [[TYPES_PACKAGE_BUILD_FAILED, 'fe/packages/i18n/package.json']]);
  assert.match(outcome.failed[0]?.message ?? '', /boom in fe\/packages\/i18n/u);
  assert.deepEqual(ran.sort(), ['be', 'fe/packages/i18n'], 'ui and web read the failed package through its dist and do not run; the failed package own program and be do');
  assert.deepEqual([...outcome.unread].sort(), ['fe/apps/web', 'fe/packages/ui'], 'they are named, not passed');
});

test('a lint of one side builds only what that side reads: a front end that cannot be built does not stop the back end', async () => {
  const { root, files, tracked } = app();
  const put = (file: string, text: string): void => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); files[file] = text; if (!tracked.includes(file)) tracked.push(file); };
  put('package.json', json({ name: 'app', workspaces: ['fe/apps/*', 'fe/packages/*', 'packages/*'] }));
  put('packages/sdk/package.json', built('@app/sdk'));
  put('packages/sdk/src/index.ts', 'export const sdk = 1;\n');
  const prepare = async (side?: string): Promise<{ order: string[]; failed: (string | undefined)[] }> => {
    const order: string[] = [];
    fs.rmSync(path.join(root, '.home'), { recursive: true, force: true });
    for (const dir of ['fe/packages/ui', 'fe/packages/i18n', 'packages/sdk']) fs.rmSync(path.join(root, dir, 'dist'), { recursive: true, force: true });
    const prepared = await prepareInputs({ repoRoot: root, tracked, env: { STARCI_CACHE_HOME: path.join(root, '.home') }, run: builder(root, order, new Set(['fe/packages/i18n'])), side });
    return { order, failed: prepareFindings(prepared).map((found) => found.path) };
  };
  assert.deepEqual(await prepare('be'), { order: ['packages/sdk'], failed: [] });
  assert.deepEqual(await prepare('packages'), { order: ['packages/sdk'], failed: [] });
  const whole = { order: ['fe/packages/i18n', 'packages/sdk'], failed: ['fe/packages/i18n/package.json'] };
  assert.deepEqual(await prepare('fe'), whole);
  assert.deepEqual(await prepare(), whole);
  put('packages/sdk/package.json', built('@app/sdk', { dependencies: { '@app/i18n': '0.0.0' } }));
  assert.deepEqual(await prepare('be'), { order: ['fe/packages/i18n'], failed: ['fe/packages/i18n/package.json'] }, 'a package of the front end that a shared one needs is built for the back end too');
});

test('the prepare step builds the packages before the first tsc, so a program that imports a dist finds it', async () => {
  const { root, files, tracked } = app();
  const order: string[] = [];
  const seen: Record<string, boolean> = {};
  const outcome = await typesAfterPrepare(createFakeSession({ files }), {
    repoRoot: root, tracked, env: { STARCI_CACHE_HOME: path.join(root, '.home') }, run: builder(root, order),
    tsc: (program) => { seen[program.name] = ['ui', 'i18n'].every((pkg) => fs.existsSync(path.join(root, 'fe/packages', pkg, 'dist/index.d.ts'))); return { status: 0, output: '', files: ['node_modules/typescript/lib/lib.d.ts'] }; },
  });
  assert.deepEqual(order, ['fe/packages/i18n', 'fe/packages/ui']);
  assert.equal(seen['fe/apps/web'], true);
  assert.equal(outcome.result.ok, true);
});

/** `app()` with a root `codegen` script, a `.gitignore` for `__generated__` and a git repository, so generated files are untracked and ignored. */
function appWithCodegen(): ReturnType<typeof app> {
  const made = app();
  fs.writeFileSync(path.join(made.root, 'package.json'), json({ name: 'app', workspaces: ['fe/apps/*', 'fe/packages/*'], scripts: { codegen: 'node scripts/codegen.mts' } }));
  made.files['package.json'] = fs.readFileSync(path.join(made.root, 'package.json'), 'utf8');
  fs.writeFileSync(path.join(made.root, '.gitignore'), '__generated__/\n');
  execFileSync('git', ['init', '-q'], { cwd: made.root });
  return made;
}

/** A command port: `npm run codegen` writes the generated file (or fails), a workspace build writes its dist. */
function generator(root: string, calls: string[], failCodegen = false): CommandRun {
  const build = builder(root, calls);
  return async (request) => {
    if (!/codegen/u.test(request.argv.at(-1) ?? '')) return build(request);
    calls.push('codegen');
    if (failCodegen) return { status: 1, stdout: '', stderr: 'Unable to find any GraphQL type definitions\n' };
    fs.mkdirSync(path.join(root, 'fe/apps/web/src/__generated__'), { recursive: true });
    fs.writeFileSync(path.join(root, 'fe/apps/web/src/__generated__/graphql.ts'), 'export type T = 1;\n');
    return { status: 0, stdout: '', stderr: '' };
  };
}

test('the prepare step runs the app codegen before the first tsc, on every run', async () => {
  const { root, files } = appWithCodegen();
  const tracked = Object.keys(files).sort();
  const calls: string[] = [];
  const env = { STARCI_CACHE_HOME: path.join(root, '.home') };
  const seen: boolean[] = [];
  const tsc = (): { status: number; output: string; files: string[] } => { seen.push(fs.existsSync(path.join(root, 'fe/apps/web/src/__generated__/graphql.ts'))); return { status: 0, output: '', files: ['node_modules/typescript/lib/lib.d.ts'] }; };
  const step = (): ReturnType<typeof typesAfterPrepare> => typesAfterPrepare(createFakeSession({ files }), { repoRoot: root, tracked, env, run: generator(root, calls), tsc });
  await step();
  assert.equal(calls[0], 'codegen', 'codegen runs before the package builds and the first tsc');
  assert.ok(seen.length > 0 && seen.every(Boolean), 'every program ran with the generated file present');
  calls.length = 0;
  await step();
  assert.equal(calls.filter((call) => call === 'codegen').length, 1, 'the same tree generates again');
  assert.ok(generatedInputs(root, 'fe/apps/web/').includes('fe/apps/web/src/__generated__/graphql.ts'));
});

test('a failed codegen is one coded failure and no program runs', async () => {
  const { root, files } = appWithCodegen();
  const calls: string[] = [];
  const ran: string[] = [];
  const outcome = await typesAfterPrepare(createFakeSession({ files }), {
    repoRoot: root, tracked: Object.keys(files).sort(), env: { STARCI_CACHE_HOME: path.join(root, '.home') }, run: generator(root, calls, true),
    tsc: (program) => { ran.push(program.name); return { status: 0, output: '', files: ['node_modules/typescript/lib/lib.d.ts'] }; },
  });
  assert.deepEqual(outcome.failed.map((found) => found.code), [TYPES_CODEGEN_FAILED]);
  assert.deepEqual(outcome.findings, []);
  assert.match(outcome.failed[0]?.message ?? '', /Unable to find any GraphQL/u);
  assert.deepEqual(ran, []);
  assert.deepEqual(calls, ['codegen'], 'the package builds are not started either');
});

test('the key of a program holds the generated files it reads: a changed output re-keys it', () => {
  const { root, files } = appWithCodegen();
  fs.mkdirSync(path.join(root, 'fe/apps/web/src/__generated__'), { recursive: true });
  const generated = path.join(root, 'fe/apps/web/src/__generated__/graphql.ts');
  fs.writeFileSync(generated, 'export type T = 1;\n');
  const session = createFakeSession({ files });
  const inputs = { untracked: generatedInputs(root, 'fe/apps/web/') };
  const same = programKey({ ...WEB, tsconfig: 'fe/apps/web/tsconfig.json' }, { ...session, root } as never, inputs);
  fs.writeFileSync(generated, 'export type T = 2;\n');
  assert.notEqual(programKey(WEB, { ...session, root } as never, inputs), same);
});

test('the generated files are listed once for the step, not once per program', async () => {
  const { root, files } = appWithCodegen();
  const listings: string[] = [];
  const real = childProcess.spawnSync;
  mock.method(childProcess, 'spawnSync', ((...args: Parameters<typeof real>) => {
    if (Array.isArray(args[1]) && args[1].includes('--ignored') && args[1].some((arg) => String(arg).includes('__generated__'))) listings.push(args[1].join(' '));
    return real(...args);
  }) as typeof real);
  syncBuiltinESMExports();
  const ran: string[] = [];
  try {
    const session = createFakeSession({ files });
    await runTypesForApp({ ...session, root }, {
      repoRoot: root, tracked: Object.keys(files).sort(), env: { STARCI_CACHE_HOME: path.join(root, '.home') },
      tsc: (program) => { ran.push(program.name); return { status: 0, output: '', files: ['node_modules/typescript/lib/lib.d.ts'] }; },
    });
  } finally {
    mock.restoreAll();
    syncBuiltinESMExports();
  }
  assert.ok(ran.length > 1, `more than one program ran: ${ran.join(', ')}`);
  assert.equal(listings.length, 1, listings.join(' | '));
});
