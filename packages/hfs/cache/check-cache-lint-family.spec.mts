// The lint family of the app check cache: what is reused, what is judged again, and that the cached answer is the one a full run gives.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import type { TestContext } from 'node:test';
import { createFakeSession } from './fake-session.mjs';
import { lintSide, type CanonDeclarations, type CrossFileInput, type EslintResult, type GraphSnapshot, type LintSideInput, type LintSideOutcome, type StylelintResult } from './lint-family.mjs';
import type { CacheRecord } from './types.mjs';

const SIDE = 'be';

/** The outcome of a run that only asks (`held`). */
const NOT_JUDGED: LintSideOutcome = { eslint: [], stylelint: [], errors: [], stats: { mode: 'diff', reason: '', checked: 0, reused: 0, newFindings: 0, knownFindings: 0, fixedFindings: 0, written: false } };

/** A side on disk and the fake linters that read it: a `type-aware` rule (a file is bad when anything it imports is), a graph rule (two files
 *  holding DUP are duplicates, each reported on the other's account), and a rule that reads the `.txt` files beside a file. */
class World {
  readonly root: string;
  readonly eslintCalls: (string[] | null)[] = [];
  readonly styleCalls: (string[] | null)[] = [];
  /** How many times the CLI process built the canon's project graph itself (the ESLint child builds its own). */
  graphBuilds = 0;
  /** Edits the tree while the linter runs (the edit-during-run case). */
  onLint: (() => void) | null = null;

  constructor(context: TestContext) {
    this.root = fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-lint-'));
    context.after(() => fs.rmSync(this.root, { recursive: true, force: true }));
    this.write('tsconfig.json', JSON.stringify({ compilerOptions: { module: 'esnext', moduleResolution: 'bundler', target: 'es2022', strict: true } }));
  }

  write(file: string, text: string): void {
    fs.mkdirSync(path.dirname(path.join(this.root, file)), { recursive: true });
    fs.writeFileSync(path.join(this.root, file), text);
  }

  remove(file: string): void {
    fs.rmSync(path.join(this.root, file));
  }

  walk(): string[] {
    const out: string[] = [];
    const visit = (folder: string): void => {
      for (const entry of fs.readdirSync(path.join(this.root, folder), { withFileTypes: true })) {
        const rel = folder === '' ? entry.name : `${folder}/${entry.name}`;
        if (entry.isDirectory()) { if (!['node_modules', '.next', 'dist'].includes(entry.name)) visit(rel); }
        else if (entry.name !== 'next-env.d.ts') out.push(rel);
      }
    };
    visit('');
    return out.sort();
  }

  get scope(): string[] {
    return this.walk().filter((file) => /\.ts$/.test(file));
  }

  get stylesheets(): string[] {
    return this.walk().filter((file) => /\.css$/.test(file));
  }

  text(file: string): string {
    return fs.readFileSync(path.join(this.root, file), 'utf8');
  }

  /** The local files `file` reaches through imports, by the fake rule's own reading (a regex over the text, independent of the cache). */
  closure(file: string): Set<string> {
    const seen = new Set<string>();
    const queue = [file];
    while (queue.length) {
      const current = queue.pop() as string;
      const text = this.text(current);
      for (const match of text.matchAll(/(?:from|import\()\s*'(\.[^']+)'/g)) {
        const target = path.posix.join(path.posix.dirname(current), match[1] as string);
        const found = [target, `${target}.ts`, `${target}/index.ts`].find((candidate) => this.scope.includes(candidate));
        if (found !== undefined && !seen.has(found)) { seen.add(found); queue.push(found); }
      }
    }
    return seen;
  }

  graph(): GraphSnapshot {
    const dup = this.scope.filter((file) => this.text(file).includes('DUP'));
    const byFile: Record<string, { rule: string; code: string; line: number; column: number; message: string }[]> = {};
    if (dup.length > 1) for (const file of dup) byFile[file] = [{ rule: 'starci-be/duplicate-code', code: 'HFS_DUPLICATE_CODE', line: 1, column: 1, message: `DUP also in ${dup.filter((other) => other !== file).join(', ')}` }];
    return { byFile };
  }

  lintOne(file: string): EslintResult {
    const messages: EslintResult['messages'] = [];
    for (const reached of [file, ...this.closure(file)]) if (this.text(reached).includes('BAD')) messages.push({ ruleId: 'fake/no-bad', message: `BAD in ${reached}`, line: 1, column: 1, endLine: 2 });
    for (const finding of this.graph().byFile[file] ?? []) messages.push({ ruleId: finding.rule, message: `[${finding.code}] ${finding.message}`, line: finding.line, column: finding.column });
    const beside = this.walk().filter((entry) => path.posix.dirname(entry) === path.posix.dirname(file) && entry.endsWith('.txt'));
    for (const entry of beside) if (this.text(entry).includes('NO')) messages.push({ ruleId: 'fake/sibling', message: `${entry} says NO`, line: 3, column: 2 });
    return { filePath: path.join(this.root, file), messages };
  }

  canon(overrides: Partial<CanonDeclarations> = {}): CanonDeclarations {
    const sibling: CrossFileInput = { rule: 'fake/sibling', kind: 'content', relativeTo: 'file', globs: ['*.txt'], appliesTo: ['**/*.ts'] };
    return { name: 'fake-canon', crossFileInputs: [sibling], graphRules: true, projectGraph: () => { this.graphBuilds += 1; return this.graph(); }, ...overrides };
  }

  styleCanon(overrides: Partial<CanonDeclarations> = {}): CanonDeclarations {
    const tokens: CrossFileInput = { rule: 'starci/token-only', kind: 'content', relativeTo: 'side', globs: ['**/globals.css'], appliesTo: ['**/*.css'] };
    return { name: 'fake-style', crossFileInputs: [tokens], graphRules: false, projectGraph: null, ...overrides };
  }

  /** Runs the family once over this tree against `records` and answers the outcome with the records it wrote. */
  async run(records: readonly CacheRecord[], options: { full?: string | null; held?: Map<string, EslintResult>; canon?: CanonDeclarations; write?: boolean; style?: boolean; styleRules?: string; styleCanon?: CanonDeclarations; gitToken?: string; handOutGraph?: boolean } = {}): Promise<{ outcome: LintSideOutcome; written: readonly CacheRecord[] | undefined }> {
    const files: Record<string, string> = {};
    // What lies in `fe/` is the other side's.
    for (const file of this.walk()) files[file.startsWith('fe/') ? file : `${SIDE}/${file}`] = this.text(file);
    const session = createFakeSession({ files, records: { [`lint/${SIDE}`]: records }, root: this.root });
    const style = options.style === true;
    const input: LintSideInput = {
      session, side: SIDE, sideRoot: this.root, scope: this.scope, stylesheets: style ? this.stylesheets : [],
      canons: [options.canon ?? this.canon()], styleCanon: style ? (options.styleCanon ?? this.styleCanon()) : null,
      ...(options.styleRules === undefined ? {} : { styleRules: options.styleRules }),
      typescript: () => ts, generated: [], gitToken: options.gitToken ?? '', full: options.full ?? null, write: options.write ?? true,
      eslint: async (list) => {
        this.eslintCalls.push(list === null ? null : [...list]);
        const results = (list ?? this.scope).map((file) => this.lintOne(file));
        this.onLint?.();
        return { results, errors: [], ...(options.handOutGraph === true ? { graph: { 'fake-canon': JSON.parse(JSON.stringify(this.graph())) as GraphSnapshot } } : {}) };
      },
      stylelint: style ? async (list) => {
        this.styleCalls.push(list === null ? null : [...list]);
        const results: StylelintResult[] = (list ?? this.stylesheets).map((file) => ({
          source: path.join(this.root, file),
          warnings: this.text(file).includes('!important') ? [{ rule: 'starci/no-important', text: `${file} uses !important`, line: 1, column: 1, endLine: 1, severity: 'error' }] : [],
        }));
        return { results, errors: [] };
      } : null,
    };
    if (options.held !== undefined) await lintSide(input, undefined, options.held);
    const outcome = options.held === undefined ? await lintSide(input) : NOT_JUDGED;
    return { outcome, written: session.replaced.get(`lint/${SIDE}`) };
  }

  /** What `records` answer for the tree as it is, without a lint. */
  async held(records: readonly CacheRecord[], full: string | null = null): Promise<Map<string, EslintResult>> {
    const held = new Map<string, EslintResult>(), asked = this.eslintCalls.length;
    const { written } = await this.run(records, { held, full });
    assert.equal(written, undefined, 'a question writes no record');
    assert.equal(this.eslintCalls.length, asked, 'a question lints nothing');
    return held;
  }

  /** Every result of the world judged in full, for comparison. */
  async full(): Promise<LintSideOutcome> {
    return (await this.run([], { full: 'compare', write: false })).outcome;
  }
}

const shape = (results: readonly EslintResult[]): string[] => results.map((result) => `${path.basename(result.filePath)}|${result.messages.map((message) => `${message.ruleId}:${message.line}:${message.column}:${message.endLine ?? ''}:${message.message}`).join('~')}`).sort();

function seed(world: World): void {
  world.write('src/a.ts', "import { b } from './b';\nexport const a = b;\n");
  world.write('src/b.ts', "import { c } from './c';\nexport const b = c;\n");
  world.write('src/c.ts', 'export const c = 1;\n');
  world.write('src/d.ts', 'export const d = 2;\n');
  world.write('other/e.ts', 'export const e = 3;\n');
}

test('a first run judges everything and writes; the next run on an unchanged tree judges nothing', async (context) => {
  const world = new World(context);
  seed(world);
  const first = await world.run([]);
  assert.equal(first.outcome.stats.mode, 'full');
  assert.equal(first.outcome.stats.checked, 5);
  assert.ok(first.written);
  const second = await world.run(first.written);
  assert.equal(second.outcome.stats.mode, 'diff');
  assert.equal(second.outcome.stats.reason, 'the side key is unchanged');
  assert.deepEqual([second.outcome.stats.checked, second.outcome.stats.reused], [0, 5]);
  assert.equal(second.written, undefined);
  assert.deepEqual(shape(second.outcome.eslint), shape(first.outcome.eslint));
});

test('what a framework build writes into a workspace package moves no install key; the declarations the package was built to do', async (context) => {
  const world = new World(context);
  seed(world);
  world.write('apps/web/package.json', JSON.stringify({ name: '@app/web' }));
  world.write('package-lock.json', JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/@app/web': { resolved: 'apps/web', link: true }, 'apps/web': { name: '@app/web' } } }));
  world.write('apps/web/dist/index.d.ts', 'export declare const web: number;\n');
  const first = await world.run([]);
  // `next build` and `next dev` write these; git ignores them and no package publishes them
  world.write('apps/web/.next/types/routes.d.ts', 'export type Route = "/";\n');
  world.write('apps/web/.next/dev/types/routes.d.ts', 'export type Route = "/dev";\n');
  world.write('apps/web/next-env.d.ts', 'import "./.next/types/routes.d.ts";\n');
  const built = await world.run(first.written as CacheRecord[]);
  assert.equal(built.outcome.stats.reason, 'the side key is unchanged');
  assert.equal(built.written, undefined);
  world.write('apps/web/dist/index.d.ts', 'export declare const web: string;\n');
  const rebuilt = await world.run(first.written as CacheRecord[]);
  assert.notEqual(rebuilt.written, undefined, 'a workspace package built to other declarations is another install');
});

test('whether a package only the other side reads was built moves no install key of this side', async (context) => {
  const world = new World(context);
  seed(world);
  world.write('package.json', JSON.stringify({ workspaces: ['fe/packages/*'] }));
  world.write('fe/packages/ui/package.json', JSON.stringify({ name: '@app/ui', types: './dist/index.d.ts', scripts: { build: 'tsc' } }));
  world.write('package-lock.json', JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/@app/ui': { resolved: 'fe/packages/ui', link: true }, 'fe/packages/ui': { name: '@app/ui' } } }));
  const first = await world.run([]);
  world.write('fe/packages/ui/dist/index.d.ts', 'export declare const ui: number;\n');
  const built = await world.run(first.written as CacheRecord[]);
  assert.equal(built.outcome.stats.reason, 'the side key is unchanged');
  assert.equal(built.written, undefined);
});

test('a changed file is judged again with the files that reach it through imports, and nothing else', async (context) => {
  const world = new World(context);
  seed(world);
  const first = await world.run([]);
  world.eslintCalls.length = 0;
  world.write('src/c.ts', 'export const c = "BAD";\n');
  const second = await world.run(first.written as CacheRecord[]);
  assert.deepEqual(world.eslintCalls, [['src/a.ts', 'src/b.ts', 'src/c.ts']]);
  assert.equal(second.outcome.stats.checked, 3);
  assert.equal(second.outcome.stats.reused, 2);
  assert.equal(second.outcome.stats.newFindings, 3);
  assert.deepEqual(shape(second.outcome.eslint), shape((await world.full()).eslint));
});

test('a bump of an installed package judges the files that import it and their importers, and nothing else', async (context) => {
  const world = new World(context);
  seed(world);
  const install = (version: string, type = 'number'): void => {
    world.write('node_modules/@s/lib/package.json', JSON.stringify({ name: '@s/lib', version, types: 'index.d.ts' }));
    world.write('node_modules/@s/lib/index.d.ts', `export declare const lib: ${type};\n`);
    world.write('package-lock.json', JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/@s/lib': { version, integrity: `sha512-${version}` } } }));
  };
  install('1.0.0');
  world.write('src/c.ts', "import { lib } from '@s/lib';\nexport const c = lib;\n");
  const first = await world.run([]);
  const unchanged = await world.run(first.written as CacheRecord[]);
  assert.equal(unchanged.outcome.stats.reason, 'the side key is unchanged');
  install('1.0.1');
  world.eslintCalls.length = 0;
  await world.run(first.written as CacheRecord[]);
  assert.deepEqual(world.eslintCalls, [], 'the same declarations under another number');
  install('1.1.0', 'string');
  const bumped = await world.run(first.written as CacheRecord[]);
  assert.deepEqual(world.eslintCalls, [['src/a.ts', 'src/b.ts', 'src/c.ts']]);
  assert.equal(bumped.outcome.stats.mode, 'diff');
  const meta = (bumped.written ?? []).find((record) => record.path === '.side');
  assert.deepEqual(Object.keys((meta?.data as { packages?: object } | undefined)?.packages ?? {}), ['*', '@s/lib lib']);
});

test('type-only imports, re-exports and dynamic imports carry a change to their importers', async (context) => {
  const world = new World(context);
  seed(world);
  world.write('src/t.ts', 'export type T = number;\n');
  world.write('src/x.ts', "import type { T } from './t';\nexport const x: T = 1;\n");
  world.write('src/y.ts', "export * from './t';\n");
  world.write('src/z.ts', "export const z = () => import('./t');\n");
  const first = await world.run([]);
  world.eslintCalls.length = 0;
  world.write('src/t.ts', 'export type T = "BAD";\n');
  const second = await world.run(first.written as CacheRecord[]);
  assert.deepEqual(world.eslintCalls, [['src/t.ts', 'src/x.ts', 'src/y.ts', 'src/z.ts']]);
  assert.deepEqual(shape(second.outcome.eslint), shape((await world.full()).eslint));
});

test('a file that stopped importing a changed file is judged again with the importers of the new graph', async (context) => {
  const world = new World(context);
  seed(world);
  const first = await world.run([]);
  world.eslintCalls.length = 0;
  world.write('src/a.ts', 'export const a = 0;\n');
  world.write('src/c.ts', 'export const c = "BAD";\n');
  const second = await world.run(first.written as CacheRecord[]);
  assert.deepEqual(world.eslintCalls, [['src/a.ts', 'src/b.ts', 'src/c.ts']]);
  assert.deepEqual(shape(second.outcome.eslint), shape((await world.full()).eslint));
});

test('a new duplicate judges an unchanged file again, because its project-graph findings changed', async (context) => {
  const world = new World(context);
  seed(world);
  world.write('src/d.ts', 'export const d = "DUP";\n');
  const first = await world.run([]);
  assert.equal(first.outcome.eslint.every((result) => result.messages.length === 0), true);
  world.eslintCalls.length = 0;
  world.write('other/e.ts', 'export const e = "DUP";\n');
  const second = await world.run(first.written as CacheRecord[]);
  assert.deepEqual(world.eslintCalls, [['other/e.ts', 'src/d.ts']]);
  assert.ok(shape(second.outcome.eslint).some((line) => line.startsWith('d.ts|starci-be/duplicate-code')));
  assert.deepEqual(shape(second.outcome.eslint), shape((await world.full()).eslint));
  // and the duplicate going away judges the survivor again
  world.eslintCalls.length = 0;
  world.write('other/e.ts', 'export const e = 3;\n');
  const third = await world.run(second.written as CacheRecord[]);
  assert.deepEqual(world.eslintCalls, [['other/e.ts', 'src/d.ts']]);
  assert.equal(third.outcome.stats.fixedFindings, 2);
  assert.deepEqual(shape(third.outcome.eslint), shape((await world.full()).eslint));
});

test('adding a path resolves the side again: a file that now resolves to the new module is judged again', async (context) => {
  const world = new World(context);
  seed(world);
  world.write('src/m/index.ts', 'export const m = 1;\n');
  world.write('src/u.ts', "import { m } from './m';\nexport const u = m;\n");
  const first = await world.run([]);
  world.eslintCalls.length = 0;
  world.write('src/m.ts', 'export const m = "BAD";\n');
  const second = await world.run(first.written as CacheRecord[]);
  assert.ok(world.eslintCalls[0]?.includes('src/u.ts'));
  assert.equal(second.outcome.stats.reused > 0, true);
  assert.deepEqual(shape(second.outcome.eslint), shape((await world.full()).eslint));
  // removing it again resolves back
  world.eslintCalls.length = 0;
  world.remove('src/m.ts');
  const third = await world.run(second.written as CacheRecord[]);
  assert.ok(world.eslintCalls[0]?.includes('src/u.ts'));
  assert.deepEqual(shape(third.outcome.eslint), shape((await world.full()).eslint));
});

test('a removed file judges the files that imported it, from the recorded graph', async (context) => {
  const world = new World(context);
  seed(world);
  const first = await world.run([]);
  world.eslintCalls.length = 0;
  world.remove('src/c.ts');
  const second = await world.run(first.written as CacheRecord[]);
  assert.deepEqual(world.eslintCalls, [['src/a.ts', 'src/b.ts']]);
  assert.equal(second.written?.some((record) => record.path === 'src/c.ts'), false);
});

test('a change to a file that declares globals judges the whole side', async (context) => {
  const world = new World(context);
  seed(world);
  world.write('src/globals.d.ts', 'declare const FLAG: number;\n');
  const first = await world.run([]);
  world.eslintCalls.length = 0;
  world.write('src/globals.d.ts', 'declare const FLAG: string;\n');
  const second = await world.run(first.written as CacheRecord[]);
  assert.deepEqual(world.eslintCalls, [null]);
  assert.equal(second.outcome.stats.mode, 'full');
  assert.match(second.outcome.stats.reason, /declares globals/);
  // a module with `declare global` counts too
  world.write('src/aug.ts', "export {};\ndeclare global { interface Window { x: number } }\n");
  const third = await world.run(second.written as CacheRecord[]);
  world.eslintCalls.length = 0;
  world.write('src/aug.ts', "export {};\ndeclare global { interface Window { y: number } }\n");
  const fourth = await world.run(third.written as CacheRecord[]);
  assert.deepEqual(world.eslintCalls, [null]);
  assert.match(fourth.outcome.stats.reason, /src\/aug\.ts declares globals/);
});

test('a file read beside the linted file is a declared input: its change judges the files that declare it', async (context) => {
  const world = new World(context);
  seed(world);
  world.write('src/notes.txt', 'fine\n');
  const first = await world.run([]);
  world.eslintCalls.length = 0;
  world.write('src/notes.txt', 'NO\n');
  const second = await world.run(first.written as CacheRecord[]);
  assert.deepEqual(world.eslintCalls, [['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts']]);
  assert.deepEqual(shape(second.outcome.eslint), shape((await world.full()).eslint));
  // an added listing entry counts as well
  world.eslintCalls.length = 0;
  world.write('other/more.txt', 'NO\n');
  const third = await world.run(second.written as CacheRecord[]);
  assert.deepEqual(world.eslintCalls, [['other/e.ts']]);
  assert.deepEqual(shape(third.outcome.eslint), shape((await world.full()).eslint));
});

test('a canon without the crossFileInputs declaration makes every change a whole-side lint; so does one without projectGraph', async (context) => {
  const world = new World(context);
  seed(world);
  const first = await world.run([]);
  world.eslintCalls.length = 0;
  world.write('src/d.ts', 'export const d = 4;\n');
  const second = await world.run(first.written as CacheRecord[], { canon: world.canon({ crossFileInputs: null }) });
  assert.deepEqual(world.eslintCalls, [null]);
  assert.match(second.outcome.stats.reason, /declares no crossFileInputs/);
  world.eslintCalls.length = 0;
  world.write('src/d.ts', 'export const d = 5;\n');
  const third = await world.run(first.written as CacheRecord[], { canon: world.canon({ projectGraph: null }) });
  assert.deepEqual(world.eslintCalls, [null]);
  assert.match(third.outcome.stats.reason, /exports no projectGraph/);
});

test('a change outside every lint scope judges nothing, and a cache of another side key is not trusted past its hashes', async (context) => {
  const world = new World(context);
  seed(world);
  world.write('README.md', 'one\n');
  const first = await world.run([]);
  world.eslintCalls.length = 0;
  world.write('README.md', 'two\n');
  const second = await world.run(first.written as CacheRecord[]);
  assert.deepEqual(world.eslintCalls, []);
  assert.equal(second.outcome.stats.checked, 0);
  assert.ok(second.written, 'the new side key is stored');
  assert.equal(second.written?.find((record) => record.step === 'meta')?.hash === first.written?.find((record) => record.step === 'meta')?.hash, false);
});

test('a record whose file differs is judged for real, and a record outside the scope is dropped', async (context) => {
  const world = new World(context);
  seed(world);
  const first = await world.run([]);
  const tampered = (first.written as CacheRecord[]).map((record) => (record.step === 'eslint' && record.path === 'src/d.ts' ? { ...record, hash: 'f'.repeat(64) } : record));
  world.eslintCalls.length = 0;
  const second = await world.run(tampered);
  assert.deepEqual(world.eslintCalls, [['src/d.ts']]);
  world.remove('src/d.ts');
  const third = await world.run(second.written as CacheRecord[]);
  assert.equal(third.written?.some((record) => record.path === 'src/d.ts'), false);
});

test('--fresh ignores the records and rewrites them', async (context) => {
  const world = new World(context);
  seed(world);
  const first = await world.run([]);
  world.eslintCalls.length = 0;
  const second = await world.run(first.written as CacheRecord[], { full: '--fresh' });
  assert.deepEqual(world.eslintCalls, [null]);
  assert.equal(second.outcome.stats.mode, 'full');
  assert.equal(second.outcome.stats.reason, '--fresh');
  assert.ok(second.written);
});

test('a file edited while the linter ran gets no record, and the records of the other files are kept', async (context) => {
  const world = new World(context);
  seed(world);
  world.onLint = () => world.write('src/d.ts', 'export const d = "edited during the run";\n');
  const first = await world.run([]);
  assert.ok(first.written);
  assert.equal(first.written.some((record) => record.path === 'src/d.ts'), false);
  assert.equal(first.written.filter((record) => record.step === 'eslint').length, 4);
});

test('a linter that cannot complete stores nothing and reports its error', async (context) => {
  const world = new World(context);
  seed(world);
  const session = createFakeSession({ files: Object.fromEntries(world.walk().map((file) => [`${SIDE}/${file}`, world.text(file)])) });
  const outcome = await lintSide({
    session, side: SIDE, sideRoot: world.root, scope: world.scope, stylesheets: [], canons: [world.canon()], styleCanon: null,
    typescript: () => ts, generated: [], full: null, write: true,
    eslint: async () => ({ results: [], errors: ['eslint could not complete'] }), stylelint: null,
  });
  assert.deepEqual(outcome.errors, ['eslint could not complete']);
  assert.equal(session.replaced.size, 0);
});

test('a stylesheet union needs the current declared inputs and matching warnings under the same rules', async (context) => {
  const world = new World(context);
  seed(world);
  const options = { style: true, styleRules: '1234567890abcdef' };
  world.write('src/one.css', 'a { color: red !important; }\n');
  world.write('src/globals.css', ':root { --x: 1; }\n');
  const prior = (await world.run([], options)).written?.find((record) => record.step === 'stylelint' && record.path === 'src/one.css');
  assert.ok(prior);
  world.write('src/globals.css', ':root { --x: 2; }\n');
  const fresh = await world.run([], options);
  assert.ok(fresh.written);
  for (const joined of [[prior, ...fresh.written], [...fresh.written, prior]]) {
    world.styleCalls.length = 0;
    const merged = await world.run(joined, options);
    assert.deepEqual(world.styleCalls, []);
    assert.deepEqual(merged.outcome.stylelint, fresh.outcome.stylelint);
    assert.deepEqual(merged.written, fresh.written);
  }
  world.styleCalls.length = 0;
  const conflict = await world.run([...fresh.written, { ...prior, findings: [] }], options);
  assert.deepEqual(world.styleCalls, [['src/one.css']]);
  assert.deepEqual(conflict.outcome.stylelint, fresh.outcome.stylelint);
  world.styleCalls.length = 0;
  await world.run([...fresh.written, prior], { style: true });
  assert.deepEqual(world.styleCalls, [['src/one.css']]);
  world.styleCalls.length = 0;
  await world.run([...fresh.written, prior], { ...options, styleRules: 'abcdef1234567890' });
  assert.deepEqual(world.styleCalls, [['src/globals.css', 'src/one.css']]);
  world.styleCalls.length = 0;
  world.write('src/globals.css', ':root { --x: 3; }\n');
  await world.run([...fresh.written, prior], options);
  assert.deepEqual(world.styleCalls, [['src/globals.css', 'src/one.css']]);
});

test('stylelint: an unchanged stylesheet is reused, a changed one judged, and the stylesheet set changing judges them all', async (context) => {
  const world = new World(context);
  seed(world);
  world.write('src/one.css', 'a { color: red; }\n');
  world.write('src/two.css', 'b { color: blue; }\n');
  const first = await world.run([], { style: true });
  world.styleCalls.length = 0;
  world.write('src/two.css', 'b { color: blue !important; }\n');
  const second = await world.run(first.written as CacheRecord[], { style: true });
  assert.deepEqual(world.styleCalls, [['src/two.css']]);
  assert.equal(second.outcome.stylelint.length, 2);
  assert.equal(second.outcome.stylelint.find((result) => result.source.endsWith('two.css'))?.warnings.length, 1);
  assert.equal(second.outcome.stylelint.find((result) => result.source.endsWith('one.css'))?.warnings.length, 0);
  world.styleCalls.length = 0;
  world.write('src/three.css', 'c { color: green; }\n');
  const third = await world.run(second.written as CacheRecord[], { style: true });
  assert.deepEqual(world.styleCalls, [['src/one.css', 'src/three.css', 'src/two.css']]);
  // a globals.css is a declared input of every stylesheet
  world.styleCalls.length = 0;
  world.write('src/globals.css', ':root { --x: 1; }\n');
  const fourth = await world.run(third.written as CacheRecord[], { style: true });
  assert.equal(world.styleCalls[0]?.length, 4);
  world.styleCalls.length = 0;
  world.write('src/globals.css', ':root { --x: 2; }\n');
  const fifth = await world.run(fourth.written as CacheRecord[], { style: true });
  assert.equal(world.styleCalls[0]?.length, 4);
  void fifth;
});

test('the records are byte-stable: two runs over one tree write the same records', async (context) => {
  const world = new World(context);
  seed(world);
  const one = await world.run([]);
  const two = await world.run([], { full: 'again' });
  assert.deepEqual(one.written, two.written);
});

test('a rule that compares with git history ties the files above its line count to the merge-base, and only those', async (context) => {
  const world = new World(context);
  seed(world);
  world.write('src/long.ts', `${'export const x = 1;\n'.repeat(8)}`);
  const history: CrossFileInput = { rule: 'fake/size-growth', kind: 'git', relativeTo: 'side', globs: [], minLines: 5, appliesTo: ['**/*.ts'] };
  const canon = world.canon({ crossFileInputs: [history] });
  const first = await world.run([], { canon, gitToken: 'base-1' });
  world.eslintCalls.length = 0;
  const same = await world.run(first.written as CacheRecord[], { canon, gitToken: 'base-1' });
  assert.deepEqual(world.eslintCalls, []);
  assert.equal(same.outcome.stats.reason, 'the side key is unchanged');
  // the base moved, and a README changed so the side key moved too: only the long file depends on the merge-base
  world.write('README.md', 'moved\n');
  const moved = await world.run(first.written as CacheRecord[], { canon, gitToken: 'base-2' });
  assert.deepEqual(world.eslintCalls, [['src/long.ts']]);
  assert.equal(moved.outcome.stats.reused, 5);
});

test('the graph records come from the snapshot the ESLint child handed out: the CLI builds no second graph, and the records are the ones a second build gives', async (context) => {
  const world = new World(context);
  seed(world);
  world.write('src/p.ts', 'export const p = "DUP";\n');
  world.write('src/q.ts', 'export const q = "DUP";\n');
  const built = await world.run([]);
  assert.equal(world.graphBuilds, 1, 'without a hand-out the CLI builds the graph after the run');
  assert.ok(built.written?.some((record) => record.step === 'graph'));

  const handed = await world.run([], { handOutGraph: true });
  assert.equal(world.graphBuilds, 1, 'with the snapshot of the child the CLI builds nothing');
  assert.deepEqual(handed.written, built.written, 'the records are byte-identical to those of a second build');
  assert.deepEqual(shape(handed.outcome.eslint), shape(built.outcome.eslint));
});

test('a canon the child handed nothing for builds its graph in the CLI, and a diff run keeps one build for its plan', async (context) => {
  const world = new World(context);
  seed(world);
  world.write('src/p.ts', 'export const p = "DUP";\n');
  world.write('src/q.ts', 'export const q = "DUP";\n');
  const first = await world.run([], { handOutGraph: true, canon: world.canon({ name: 'another-canon' }) });
  assert.equal(world.graphBuilds, 1, 'a snapshot under another canon name does not belong to this canon');
  assert.ok(first.written?.some((record) => record.step === 'graph'));
  world.graphBuilds = 0;
  world.write('src/c.ts', 'export const c = "BAD";\n');
  const second = await world.run(first.written as CacheRecord[], { handOutGraph: true });
  assert.equal(world.graphBuilds, 1, 'the plan of a diff compares with the recorded findings, once; the records reuse that build');
  assert.deepEqual(shape(second.outcome.eslint), shape((await world.full()).eslint));
});

test('asked what the records answer, the family gives the results the gate would reuse and no other: a file whose import moved is left out, and what is given is what a full run says', async (context) => {
  const world = new World(context);
  seed(world);
  world.write('src/d.ts', 'export const d = "BAD";\n');
  const { written } = await world.run([]);
  assert.ok(written);
  const everything = await world.held(written);
  assert.deepEqual([...everything.keys()].sort(), world.scope);
  assert.deepEqual(shape([...everything.values()]), shape((await world.full()).eslint), 'a recorded finding is given as it was found');
  assert.deepEqual([...await world.held([])], [], 'no record');
  assert.deepEqual([...await world.held(written, 'asked fresh')], [], 'a run that reads no record');

  world.write('src/c.ts', 'export const c = "BAD";\n');
  const after = await world.held(written);
  const now = new Map((await world.full()).eslint.map((result) => [path.relative(world.root, result.filePath).replaceAll('\\', '/'), result]));
  assert.equal(after.has('src/c.ts') || after.has('src/b.ts') || after.has('src/a.ts'), false, 'the new finding of a reader is never answered from before');
  assert.ok(now.get('src/a.ts')?.messages.some((message) => message.message.includes('BAD')));
  assert.deepEqual([...after.keys()].sort(), ['other/e.ts', 'src/d.ts']);
  for (const [file, result] of after) assert.deepEqual(shape([result]), shape([now.get(file) as EslintResult]));

  // the gate judges the tree as it is, and then its records answer for every file again
  const judged = await world.run(written);
  assert.deepEqual([...(await world.held(judged.written ?? [])).keys()].sort(), world.scope);
});
