// The lint family with a table of rules: a raised lint package judges the files that did not change for its moved rules alone, and the answer is the one a full run gives.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import type { TestContext } from 'node:test';
import { createFakeSession } from './fake-session.mjs';
import { lintSide, type CanonDeclarations, type EslintResult, type GraphFinding, type LintSideOutcome, type RuleGroup } from './lint-family.mjs';
import { stampOf, type RuleTable } from './rule-digest.mjs';
import type { CacheRecord } from './types.mjs';

type Rule = (file: string, world: World) => { line: number; message: string }[];
/** The lint packages as installed: each rule's code (its digest is `version`), and which of them are of a special kind. */
interface Installed { behavior?: Record<string, string>; rules: Record<string, { version: string; judge: Rule }>; frame?: string; graph?: string[]; program?: string[]; deep?: string[]; noted?: string[]; /** Which files each noted rule is handed, by linted file; without it the linter says nothing of notes. */ handed?: Record<string, (file: string) => string[]>; disk?: string[]; scripts?: string[]; declaration?: string[]; untyped?: string[]; declared?: NonNullable<CanonDeclarations['crossFileInputs']> }

const word = (text: string, message = `holds ${text}`): Rule => (file, world) => (world.text(`be/${file}`).includes(text) ? [{ line: 1, message }] : []);
const tableOf = (installed: Installed): RuleTable => ({
  frame: installed.frame ?? 'frame', ...(installed.behavior === undefined ? {} : { behavior: installed.behavior }), rules: Object.fromEntries(Object.entries(installed.rules).map(([name, rule]) => [name, rule.version])),
  graph: installed.graph ?? [], program: installed.program ?? [], deep: installed.deep ?? [], noted: installed.noted ?? [], disk: installed.disk ?? [], scripts: installed.scripts ?? [], declaration: installed.declaration ?? [], untyped: installed.untyped ?? [], unfollowed: [],
});

/** TypeScript's own declarations are the same files for every program of this spec: each is read and parsed once. */
const LIBRARY = path.dirname(ts.getDefaultLibFilePath({}));
const libraries = new Map<string, ts.SourceFile>();
function hostOf(options: ts.CompilerOptions): ts.CompilerHost {
  const host = ts.createCompilerHost(options), read = host.getSourceFile.bind(host);
  host.getSourceFile = (file, language, onError, fresh) => {
    if (path.dirname(file) !== LIBRARY) return read(file, language, onError, fresh);
    const key = `${file}\0${JSON.stringify(language)}`, held = libraries.get(key) ?? read(file, language, onError, fresh);
    if (held !== undefined) libraries.set(key, held);
    return held;
  };
  return host;
}

class World {
  readonly root: string;
  /** The program of the side as the tree is in this run, built once for every file a typed rule judges. */
  program: ts.Program | undefined;
  /** Per call of the linter: the files it was given and the groups that owe some rules only. */
  readonly calls: { files: readonly string[] | null; only: readonly RuleGroup[] }[] = [];
  /** A file whose narrowed run answers with a message that names no rule. */
  unreadable = '';

  constructor(context: TestContext, files: Record<string, string>) {
    this.root = fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-rules-'));
    context.after(() => fs.rmSync(this.root, { recursive: true, force: true }));
    this.write('package.json', '{"name":"app","workspaces":["be"]}');
    this.write('be/package.json', '{"name":"be"}');
    this.write('be/tsconfig.json', JSON.stringify({ compilerOptions: { module: 'esnext', moduleResolution: 'bundler', target: 'es2022', strict: true } }));
    for (const [file, text] of Object.entries(files)) this.write(file, text);
  }

  write(file: string, text: string): void {
    fs.mkdirSync(path.dirname(path.join(this.root, file)), { recursive: true });
    fs.writeFileSync(path.join(this.root, file), text);
  }
  /** The lockfile of what is installed now: each package by its version, the content being what the version stands for. */
  /** Writes the lockfile of what lies in node_modules; `npm ci` leaves the same in its own record of the install, a pulled raise does not. */
  lock(installed = true): void {
    const installs = this.paths.filter((file) => /^(?:node_modules\/(?:@[^/]+\/)?[^/]+\/)+package\.json$/u.test(file)).map((file) => { const { version, dependencies } = JSON.parse(this.text(file)) as { version: string; dependencies?: object }; return [path.posix.dirname(file), { version, integrity: `sha512-${version}`, dependencies: dependencies ?? {} }]; });
    const text = JSON.stringify({ lockfileVersion: 3, packages: Object.fromEntries(installs) });
    this.write('package-lock.json', text);
    if (installed) this.write('node_modules/.package-lock.json', text);
  }
  text(file: string): string { return fs.readFileSync(path.join(this.root, file), 'utf8'); }
  get paths(): string[] {
    return (fs.readdirSync(this.root, { recursive: true }) as string[]).map((file) => file.replaceAll('\\', '/')).filter((file) => fs.statSync(path.join(this.root, file)).isFile()).sort();
  }
  get scope(): string[] { return this.paths.filter((file) => file.startsWith('be/') && file.endsWith('.ts')).map((file) => file.slice(3)); }

  lint(file: string, installed: Installed, asked: ReadonlySet<string> | null): EslintResult {
    const messages = Object.entries(installed.rules).filter(([name]) => asked === null || asked.has(name)).flatMap(([ruleId, rule]) => rule.judge(file, this).map(({ line, message }) => ({ ruleId, line, column: 1, message, endLine: line })));
    const notes = installed.handed === undefined ? {} : { foreign: Object.fromEntries(Object.entries(installed.handed).filter(([name]) => asked === null || asked.has(name)).map(([name, of]) => [name, of(file)] as const).filter(([, files]) => files.length > 0)) };
    return { ...notes, filePath: path.join(this.root, 'be', file), messages: asked !== null && file === this.unreadable ? [{ ruleId: null as unknown as string, line: 1, column: 1, message: 'cannot be read' }] : messages };
  }

  async run(records: readonly CacheRecord[], installed: Installed, options: { full?: string; journaled?: unknown[] } = {}): Promise<{ outcome: LintSideOutcome; records: CacheRecord[]; asked: { whole: string[]; only: Record<string, string[]> } }> {
    const session = createFakeSession({ files: Object.fromEntries(this.paths.map((file) => [file, this.text(file)])), records: { 'lint/be': records }, root: this.root });
    const byFile = (): Record<string, GraphFinding[]> => Object.fromEntries(this.scope.flatMap((file) => { const found = (installed.graph ?? []).flatMap((rule) => (installed.rules[rule]?.judge(file, this) ?? []).map(({ line }) => ({ rule, code: 'G', line, column: 1, message: 'graph' }))); return found.length === 0 ? [] : [[file, found]]; }));
    const first = this.calls.length;
    this.program = undefined;
    const outcome = await lintSide({
      session, side: 'be', sideRoot: path.join(this.root, 'be'), scope: this.scope, stylesheets: [], styleCanon: null, stylelint: null,
      canons: [{ name: 'canon', crossFileInputs: installed.declared ?? [], graphRules: true, projectGraph: () => ({ byFile: byFile() }) }],
      typescript: () => ts, generated: [], full: options.full ?? null, write: true, rules: tableOf(installed),
      eslint: async (files, _stream, ask) => {
        const only = ask?.only ?? [];
        this.calls.push({ files, only });
        return { results: (files ?? this.scope).map((file) => { const group = only.find((entry) => entry.files.includes(file)); return this.lint(file, installed, group === undefined ? null : new Set(group.rules)); }), errors: [] };
      },
    });
    const calls = this.calls.slice(first), only: Record<string, string[]> = {};
    for (const call of calls) for (const group of call.only) for (const file of group.files) only[file] = [...group.rules];
    const whole = calls.flatMap((call) => (call.files ?? this.scope).filter((file) => !call.only.some((group) => group.files.includes(file)))).sort();
    return { outcome, records: (session.replaced.get('lint/be') ?? records) as CacheRecord[], asked: { whole, only } };
  }

  /** The findings of a cached run, checked against a full run over the same tree and packages, record by record. */
  async same(records: readonly CacheRecord[], installed: Installed): Promise<Awaited<ReturnType<World['run']>>> {
    const cached = await this.run(records, installed), full = await this.run([], installed, { full: 'fresh' });
    const plain = (outcome: LintSideOutcome): unknown => outcome.eslint.map((result) => [path.relative(this.root, result.filePath), result.messages.map(({ ruleId, line, column, message, endLine }) => [ruleId, line, column, message, endLine]).sort()]).sort();
    assert.deepEqual(plain(cached.outcome), plain(full.outcome));
    assert.deepEqual([...cached.records].sort(byKey), [...full.records].sort(byKey));
    return cached;
  }
}
const byKey = (a: CacheRecord, b: CacheRecord): number => (`${a.step}\0${a.path}` < `${b.step}\0${b.path}` ? -1 : 1);

const FILES = { 'be/src/a.ts': 'export const a: string = "ONE"\n', 'be/src/b.ts': 'export const b: string = "TWO"\n', 'be/src/c.ts': 'export const c: string = "ONE TWO"\n' };
const base = (): Installed => ({ rules: { 'x/one': { version: '1', judge: word('ONE') }, 'x/two': { version: '1', judge: word('TWO') } } });

test('the same rules judge nothing again, whatever number their packages carry', async (context) => {
  const world = new World(context, FILES);
  const first = await world.run([], base());
  const second = await world.same(first.records, base());
  assert.deepEqual(second.asked, { whole: [], only: {} });
});

test('a moved rule alone is run over the unchanged files, its new fault is found and the other findings stand', async (context) => {
  const world = new World(context, FILES);
  const { records } = await world.run([], base());
  const raised = base();
  raised.rules['x/two'] = { version: '2', judge: word('ONE', 'the new fault') };
  const second = await world.same(records, raised);
  assert.deepEqual(second.asked, { whole: [], only: { 'src/a.ts': ['x/two'], 'src/b.ts': ['x/two'], 'src/c.ts': ['x/two'] } });
  assert.deepEqual(second.outcome.eslint[0]?.messages.map((message) => message.message), ['holds ONE', 'the new fault']);
  const back = await world.same(second.records, base());
  assert.deepEqual(back.asked.whole, []);
});

test('a new rule is run, a removed rule takes its findings along, and an edited file is judged by every rule', async (context) => {
  const world = new World(context, FILES);
  const { records } = await world.run([], base());
  world.write('be/src/a.ts', 'export const a: string = "TWO"\n');
  const raised: Installed = { rules: { 'x/two': { version: '1', judge: word('TWO') }, 'x/three': { version: '1', judge: word('ONE', 'three') } }, untyped: ['x/three'] };
  const second = await world.same(records, raised);
  assert.deepEqual(second.asked, { whole: ['src/a.ts'], only: { 'src/b.ts': ['x/three'], 'src/c.ts': ['x/three'] } });
  assert.deepEqual(world.calls.at(1)?.only.map((group) => group.untyped), [true]);
});

test('a moved parser or setting, and records that do not name their rules, judge the side whole', async (context) => {
  const world = new World(context, FILES);
  const { records } = await world.run([], base());
  const other = await world.same(records, { ...base(), frame: 'another' });
  assert.equal(other.asked.whole.length, 3);
  assert.match(other.outcome.stats.reason, /parser, the settings or the linter/);
  const lost = records.filter((record) => record.step !== 'rules'), raised = base();
  assert.deepEqual((await world.same(lost, base())).asked, { whole: [], only: {} }, 'the table installed now is the one the records name, and it is written again');
  raised.rules['x/two'] = { version: '2', judge: word('TWO') };
  assert.equal((await world.same(lost, raised)).asked.whole.length, 3);
});

test('records of two branches that judged under different rules: each file owes what its own branch did not judge', async (context) => {
  const world = new World(context, FILES);
  const raised = base();
  raised.rules['x/two'] = { version: '2', judge: word('ONE', 'the new fault') };
  const main = await world.run([], raised);
  world.write('be/src/d.ts', 'export const d: string = "ONE"\n');
  const lane = await world.run([], base());
  const joined = [...main.records, ...lane.records.filter((record) => record.path === 'src/d.ts' || record.step === 'rules' || record.step === 'meta')];
  assert.equal(joined.filter((record) => record.step === 'rules').length, 2);
  const merged = await world.same(joined, raised);
  assert.deepEqual(merged.asked, { whole: [], only: { 'src/d.ts': ['x/two'] } });
});

test('a lint union can use the current rule stamp only when the rest of both records agrees', async (context) => {
  const world = new World(context, FILES);
  const raised = base();
  raised.rules['x/one'] = { version: '2', judge: word('ONE') };
  const old = await world.run([], base()), current = await world.run([], raised);
  const prior = old.records.find((record) => record.step === 'eslint' && record.path === 'src/a.ts');
  assert.ok(prior);
  // Git may keep only the current rule table. No old verdict is translated to the new stamp.
  for (const joined of [[...current.records, prior], [prior, ...current.records]]) {
    const merged = await world.same(joined, raised);
    assert.deepEqual(merged.asked, { whole: [], only: {} });
    assert.deepEqual((await world.same(merged.records, raised)).asked, { whole: [], only: {} });
  }
  const previous = prior.data as Record<string, string>;
  for (const other of [
    { ...prior, findings: [] },
    { ...prior, data: { ...previous, reads: 'different' } },
    { ...prior, data: { ...previous, rules: 'broken' } },
  ]) {
    assert.deepEqual((await world.same([...current.records, other], raised)).asked.whole, ['src/a.ts']);
  }
  const withoutTable = current.records.filter((record) => record.step !== 'rules');
  assert.deepEqual((await world.same([...withoutTable, prior], raised)).asked.whole, ['src/a.ts']);
  const newer = base();
  newer.rules['x/one'] = { version: '3', judge: word('ONE', 'changed finding') };
  assert.ok((await world.same([...current.records, prior], newer)).asked.whole.includes('src/a.ts'));
});

test('a file judged beside other imports than the tree holds is judged again, though neither file differs from its record', async (context) => {
  const world = new World(context, { 'be/src/act.ts': 'export function act(): void {}\n', 'be/src/other.ts': 'export const other: number = 1\n' });
  const installed: Installed = { rules: { 'x/await': { version: '1', judge: (file, at) => (/act\(\)/u.test(at.text(`be/${file}`)) && !/await/u.test(at.text(`be/${file}`)) && file !== 'src/act.ts' && at.text('be/src/act.ts').includes('async') ? [{ line: 2, message: 'not awaited' }] : []) } } };
  const before = 'import { act } from "./act"\nexport function run(): void { act() }\n';
  world.write('be/src/caller.ts', before);
  const lane = await world.run([], installed);
  fs.rmSync(path.join(world.root, 'be/src/caller.ts'));
  world.write('be/src/act.ts', 'export async function act(): Promise<void> {}\n');
  const main = await world.run([], installed);
  world.write('be/src/caller.ts', before);
  const merged = await world.same([...main.records, ...lane.records.filter((record) => record.path === 'src/caller.ts' || record.step === 'meta')], installed);
  assert.deepEqual(merged.asked.whole, ['src/caller.ts']);
  assert.equal(merged.outcome.eslint.flatMap((result) => result.messages).length, 1);
});

test('a rule that reads the whole program runs again when any source moved, only where its declaration says it can report', async (context) => {
  const world = new World(context, { 'be/src/queues/a.job.ts': 'export const next: string = "b"\n', 'be/src/queues/b.job.ts': 'export const job: string = "b"\n', 'be/src/free.ts': 'export const free: number = 1\n' });
  const names: Rule = (file, at) => (file.endsWith('a.job.ts') && !at.scope.some((entry) => entry.endsWith('b.job.ts')) ? [{ line: 1, message: 'no job is named b' }] : []);
  const installed: Installed = { rules: { 'x/next': { version: '1', judge: names }, 'x/one': { version: '1', judge: word('ONE') } }, program: ['x/next'], declared: [{ rule: 'next', kind: 'program', relativeTo: 'side', globs: ['**/*.ts'], appliesTo: ['src/queues/**/*.ts'], mentions: ['next'] }] };
  const { records } = await world.run([], installed);
  fs.rmSync(path.join(world.root, 'be/src/queues/b.job.ts'));
  const second = await world.same(records, installed);
  assert.deepEqual(second.asked, { whole: [], only: { 'src/queues/a.job.ts': ['x/next'] } });
  const undeclared = await world.same(records, { ...installed, declared: [] });
  assert.deepEqual(undeclared.asked.only, { 'src/free.ts': ['x/next'], 'src/queues/a.job.ts': ['x/next'] });
});

test('a body edited behind an unchanged type judges every file that reaches it again, by the rules that may follow a use into it and by no other', async (context) => {
  const world = new World(context, {
    'be/src/place.service.ts': 'export function place(): void { transaction() }\ndeclare function transaction(): void\n', 'be/src/middle.ts': 'import { place } from "./place.service"\nexport function middle(): void { place() }\n',
    'be/src/place.handler.ts': 'import { middle } from "./middle"\nexport function handle(): void { middle() }\n', 'be/src/free.ts': 'export const free: number = 1\n',
  });
  const follows: Rule = (file, at) => (file.endsWith('.handler.ts') && !at.text('be/src/place.service.ts').includes('{ transaction() }') ? [{ line: 2, message: 'the service has no transaction' }] : []);
  const installed: Installed = { rules: { 'x/follows': { version: '1', judge: follows }, 'x/one': { version: '1', judge: word('ONE') } }, deep: ['x/follows'] };
  const { records } = await world.run([], installed);
  world.write('be/src/place.service.ts', 'export function place(): void { nothing() }\ndeclare function nothing(): void\n');
  const second = await world.same(records, installed);
  assert.deepEqual(second.asked, { whole: ['src/place.service.ts'], only: { 'src/middle.ts': ['x/follows'], 'src/place.handler.ts': ['x/follows'] } });
  assert.deepEqual(second.outcome.eslint.flatMap((result) => result.messages.map((message) => message.message)), ['the service has no transaction']);
  assert.deepEqual((await world.same(second.records, installed)).asked, { whole: [], only: {} });
});

/** A rule that follows `place` from a handler to the body it finds, and says when that body holds no transaction. */
const NOTED_FILES = {
  'be/src/place.service.ts': 'export function place(): void { transaction() }\ndeclare function transaction(): void\n', 'be/src/other.service.ts': 'export function place(): void { transaction() }\ndeclare function transaction(): void\n',
  'be/src/free.ts': 'export const free: number = 1\n', 'be/src/reader.ts': 'import { free } from "./free"\nexport const reader: number = free\n',
  'be/src/place.handler.ts': 'import { place } from "./place.service"\nimport { free } from "./free"\nexport function handle(): number { place(); return free }\n',
};
const followed: Rule = (file, at) => (file.endsWith('.handler.ts') && !at.text('be/src/place.service.ts').includes('{ transaction() }') ? [{ line: 3, message: 'the service has no transaction' }] : []);
const notedBy = (of?: (file: string) => string[]): Installed => ({ rules: { 'x/follows': { version: '1', judge: followed }, 'x/one': { version: '1', judge: word('ONE') } }, noted: ['x/follows'], ...(of === undefined ? {} : { handed: { 'x/follows': of } }) });
const toService = notedBy((file) => (file.endsWith('.handler.ts') ? ['src/place.service.ts'] : []));

test('a rule that notes what it was handed is judged again where a noted file moved, and nowhere else', async (context) => {
  const world = new World(context, NOTED_FILES), { records } = await world.run([], toService);
  assert.deepEqual((await world.same(records, toService)).asked, { whole: [], only: {} });
  // the handler imports `free` too, whose text says nothing to this rule
  world.write('be/src/free.ts', 'export const free: number = 2\n');
  const beside = await world.same(records, toService);
  assert.deepEqual(beside.asked, { whole: ['src/free.ts'], only: {} });
  world.write('be/src/place.service.ts', 'export function place(): void { nothing() }\ndeclare function nothing(): void\n');
  const moved = await world.same(beside.records, toService);
  assert.deepEqual(moved.asked, { whole: ['src/place.service.ts'], only: { 'src/place.handler.ts': ['x/follows'] } });
  assert.deepEqual(moved.outcome.eslint.flatMap((result) => result.messages.map((message) => message.message)), ['the service has no transaction']);
  assert.deepEqual((await world.same(moved.records, toService)).asked, { whole: [], only: {} });
});

test('a noted file that leads elsewhere now moves the rule, though its text is what it was', async (context) => {
  const world = new World(context, { ...NOTED_FILES, 'be/src/door.ts': 'export { place } from "./place.service"\n', 'be/src/middle.ts': 'import { place } from "./door"\nexport function middle(): void { place() }\n', 'be/src/last.ts': 'import { middle } from "./middle"\nexport function last(): void { middle() }\n' });
  const { records } = await world.run([], notedBy((file) => (file === 'src/last.ts' ? ['src/middle.ts', 'src/place.service.ts'] : [])));
  world.write('be/src/door.ts', 'export { place } from "./other.service"\n');
  const second = await world.same(records, notedBy((file) => (file === 'src/last.ts' ? ['src/middle.ts', 'src/other.service.ts'] : [])));
  assert.deepEqual(second.asked, { whole: ['src/door.ts', 'src/middle.ts'], only: { 'src/last.ts': ['x/follows'] } });
});

test('a rule that walks every source is judged again where it walked, when any source moves', async (context) => {
  const walks = notedBy((file) => (file.endsWith('.handler.ts') ? ['*'] : [])), world = new World(context, NOTED_FILES), { records } = await world.run([], walks);
  world.write('be/src/reader.ts', 'export const reader: number = 3\n');
  assert.deepEqual((await world.same(records, walks)).asked, { whole: ['src/reader.ts'], only: { 'src/place.handler.ts': ['x/follows'] } });
});

/** A rule over the handler that walks the queue sources naming a word, and says when none of them declares the job: the door notes the query beside what matched. */
const QUEUES = `?${JSON.stringify({ paths: ['**/queues/**/*.ts'], words: ['defineJob'] })}`;
const jobs = (at: World): string[] => at.scope.filter((file) => file.startsWith('src/queues/') && at.text(`be/${file}`).includes('defineJob'));
const walked: Installed = {
  rules: { 'x/walks': { version: '1', judge: (file, at) => (file.endsWith('.handler.ts') && !jobs(at).some((one) => at.text(`be/${one}`).includes('"send"')) ? [{ line: 1, message: 'no job is named send' }] : []) }, 'x/one': { version: '1', judge: word('ONE') } },
  noted: ['x/walks'],
};
const queried = (world: World): Installed => ({ ...walked, handed: { 'x/walks': (file) => (file.endsWith('.handler.ts') ? [QUEUES, ...jobs(world)] : []) } });

test('a walk that names its query is judged again where a matching file is edited, added or removed, and by no other source', async (context) => {
  const world = new World(context, {
    'be/src/place.handler.ts': 'export function handle(): void {}\n', 'be/src/queues/a.job.ts': 'export {}\ndeclare function defineJob(name: string): void\ndefineJob("other")\n',
    'be/src/queues/plain.ts': 'export const plain: number = 1\n', 'be/src/free.ts': 'export const free: number = 1\n',
  });
  let { records } = await world.run([], queried(world));
  const step = async (whole: string[], rejudged: boolean, findings: string[]): Promise<void> => {
    const next = await world.same(records, queried(world));
    assert.deepEqual(next.asked, { whole, only: rejudged ? { 'src/place.handler.ts': ['x/walks'] } : {} });
    assert.deepEqual(next.outcome.eslint.flatMap((result) => result.messages.map((message) => message.message)), findings);
    records = next.records;
  };
  const none = ['no job is named send'];
  // a source outside the paths, and a source inside them without the word, say nothing to the walk
  world.write('be/src/free.ts', 'export const free: number = 2\n');
  await step(['src/free.ts'], false, none);
  world.write('be/src/queues/plain.ts', 'export const plain: number = 2\n');
  await step(['src/queues/plain.ts'], false, none);
  world.write('be/src/queues/b.job.ts', 'export {}\ndeclare function defineJob(name: string): void\ndefineJob("send")\n');
  await step(['src/queues/b.job.ts'], true, []);
  world.write('be/src/queues/b.job.ts', 'export {}\ndeclare function defineJob(name: string): void\ndefineJob("sent")\n');
  await step(['src/queues/b.job.ts'], true, none);
  world.write('be/src/queues/b.job.ts', 'export {}\ndeclare function defineJob(name: string): void\ndefineJob("send")\n');
  await step(['src/queues/b.job.ts'], true, []);
  fs.rmSync(path.join(world.root, 'be/src/queues/b.job.ts'));
  await step([], true, none);
});

test('a source that takes a word of a query under another name makes every source of the paths count', async (context) => {
  const world = new World(context, { 'be/src/place.handler.ts': 'export function handle(): void {}\n', 'be/src/queues/plain.ts': 'export const plain: number = 1\n', 'be/src/door.ts': 'export const door: number = 1\n' });
  const first = await world.run([], queried(world));
  world.write('be/src/door.ts', 'export { defineJob as make } from "./queues/plain"\n');
  const renamed = await world.same(first.records, queried(world));
  assert.deepEqual(renamed.asked.only, { 'src/place.handler.ts': ['x/walks'] });
  world.write('be/src/queues/plain.ts', 'export const plain: number = 2\n');
  assert.deepEqual((await world.same(renamed.records, queried(world))).asked.only, { 'src/place.handler.ts': ['x/walks'] });
});

test('a note that holds a query of another shape is no record of what the rule read', async (context) => {
  const world = new World(context, NOTED_FILES), of = (query: string): Installed => notedBy((file) => (file.endsWith('.handler.ts') ? [query] : []));
  const { records } = await world.run([], of('?{"globs":["**/*.ts"]}'));
  assert.deepEqual((await world.same(records, of('?{"globs":["**/*.ts"]}'))).asked.only, { 'src/place.handler.ts': ['x/follows'] });
});

test('a verdict without notes is no verdict of a rule that owes them, and one run gives it them', async (context) => {
  const world = new World(context, NOTED_FILES), { records } = await world.run([], notedBy());
  const second = await world.same(records, toService);
  assert.deepEqual(second.asked, { whole: [], only: Object.fromEntries(world.scope.map((file) => [file, ['x/follows']])) });
  assert.deepEqual((await world.same(second.records, toService)).asked, { whole: [], only: {} });
});

test('a moved manifest judges the files below it again by the rules that may read it without saying so: a range counts, a script for the rules that know of scripts, its own number and the pin of a package of ours do not', async (context) => {
  const world = new World(context, { ...FILES, 'be/src/tool/package.json': '{"name":"tool"}', 'be/src/tool/t.ts': 'export const t: number = 1\n' });
  const reads: Rule = (_file, at) => (at.text('package.json').includes('"react":"^19') ? [{ line: 1, message: 'react 19' }] : []);
  const installed: Installed = { rules: { 'x/one': { version: '1', judge: word('ONE') }, 'other/react': { version: '1', judge: reads }, 'other/runs': { version: '1', judge: () => [] } }, disk: ['other/react', 'other/runs'], scripts: ['other/runs'] };
  world.write('package.json', '{"name":"app","workspaces":["be"],"dependencies":{"react":"^18.0.0"}}');
  const { records } = await world.run([], installed);
  world.write('package.json', '{"name":"app","workspaces":["be"],"dependencies":{"react":"^19.0.0"}}');
  const second = await world.same(records, installed);
  assert.deepEqual(second.asked, { whole: [], only: Object.fromEntries(['a', 'b', 'c', 'tool/t'].map((file) => [`src/${file}.ts`, ['other/react', 'other/runs']])) });
  world.write('package.json', '{"name":"app","version":"3.0.0","workspaces":["be"],"dependencies":{"react":"^19.0.0"}}');
  assert.deepEqual((await world.same(second.records, installed)).asked, { whole: [], only: {} });
  world.write('package.json', '{"name":"app","scripts":{"a":"b"},"workspaces":["be"],"dependencies":{"react":"^19.0.0"}}');
  assert.deepEqual((await world.same(second.records, installed)).asked, { whole: [], only: Object.fromEntries(['a', 'b', 'c', 'tool/t'].map((file) => [`src/${file}.ts`, ['other/runs']])) });
  const pinned = (version: string): string => `{"name":"app","workspaces":["be"],"dependencies":{"react":"^19.0.0","@starci/x":"${version}"},"overrides":{"@starci/x":"${version}","other":{"@starci/x":"${version}"}}}`;
  world.write('package.json', pinned('1.0.0'));
  const pins = await world.same(second.records, installed);
  world.write('package.json', pinned('2.0.0'));
  assert.deepEqual((await world.same(pins.records, installed)).asked, { whole: [], only: {} });
  world.write('package.json', '{"name":"app","workspaces":["be"],"dependencies":{"react":"^19.0.0"}}');
  world.write('be/src/tool/package.json', '{"name":"tool","dependencies":{"left-pad":"1.0.0"}}');
  assert.deepEqual((await world.same(second.records, installed)).asked, { whole: [], only: { 'src/tool/t.ts': ['other/react', 'other/runs'] } });
});

test('a moved manifest judges only the rules that declare it, also when nothing of the side moved', async (context) => {
  const world = new World(context, FILES);
  const reads: Rule = (_file, at) => (at.text('package.json').includes('left-pad') ? [] : [{ line: 1, message: 'left-pad is not declared' }]);
  const installed: Installed = { rules: { 'x/one': { version: '1', judge: word('ONE') }, 'x/owner': { version: '1', judge: reads } }, declared: [{ rule: 'owner', kind: 'content', relativeTo: 'side', globs: ['../package.json'], appliesTo: ['**/*.ts'] }] };
  const { records } = await world.run([], installed);
  world.write('package.json', '{"name":"app","workspaces":["be"],"dependencies":{"left-pad":"^1.0.0"}}');
  const second = await world.same(records, installed);
  assert.deepEqual(second.asked, { whole: [], only: { 'src/a.ts': ['x/owner'], 'src/b.ts': ['x/owner'], 'src/c.ts': ['x/owner'] } });
  world.write('package.json', '{"name":"app","version":"2.0.0","description":"other words","scripts":{"a":"b"},"//":"a note","workspaces":["be"],"dependencies":{"left-pad":"^2.0.0"}}');
  assert.deepEqual((await world.same(second.records, installed)).asked, { whole: [], only: {} });
  world.write('be/package.json', '{"name":"be","type":"module"}');
  assert.equal((await world.same(second.records, installed)).asked.whole.length, 3);
});

test('a graph rule that reports in another way is run again only where the graph has a finding', async (context) => {
  const world = new World(context, FILES);
  const installed: Installed = { rules: { 'x/one': { version: '1', judge: word('ONE') }, 'x/twin': { version: '1', judge: word('TWO', 'twin') } }, graph: ['x/twin'] };
  const { records } = await world.run([], installed);
  const raised: Installed = { ...installed, rules: { ...installed.rules, 'x/twin': { version: '2', judge: word('TWO', 'said in another way') } } };
  const result = await world.same(records, raised);
  assert.deepEqual(result.asked, { whole: [], only: { 'src/b.ts': ['x/twin'], 'src/c.ts': ['x/twin'] } });
  assert.deepEqual((await world.same(result.records, raised)).asked, { whole: [], only: {} });
});

test('a file that answers with a message of no rule is judged whole', async (context) => {
  const world = new World(context, FILES);
  const { records } = await world.run([], base());
  const raised = base();
  raised.rules['x/two'] = { version: '2', judge: word('TWO') };
  world.unreadable = 'src/b.ts';
  const second = await world.same(records, raised);
  assert.deepEqual(second.asked.whole, ['src/b.ts']);
});

test('a file whose comments switch rules off is judged whole when any rule moved or went', async (context) => {
  const world = new World(context, { ...FILES, 'be/src/d.ts': '// eslint-disable-next-line x/two\nexport const d: string = "TWO"\n' });
  const { records } = await world.run([], base());
  const raised = base(), fewer = base();
  raised.rules['x/two'] = { version: '2', judge: word('TWO') };
  delete fewer.rules['x/two'];
  assert.deepEqual((await world.same(records, raised)).asked.whole, ['src/d.ts']);
  assert.deepEqual((await world.same(records, fewer)).asked, { whole: ['src/d.ts'], only: {} });
});

test('the stamp names the table by its content', () => {
  const one = tableOf(base()), two = tableOf({ ...base(), frame: 'another' });
  assert.equal(stampOf(one), stampOf(structuredClone(one)));
  assert.notEqual(stampOf(one), stampOf(two));
});

function typedProgram(side: string): ts.Program {
  const config = ts.parseJsonConfigFileContent(ts.readConfigFile(path.join(side, 'tsconfig.json'), (name) => fs.readFileSync(name, 'utf8')).config, ts.sys, side, {}, path.join(side, 'tsconfig.json'));
  const options = { ...config.options, noEmit: true, skipLibCheck: true };
  return ts.createProgram(config.fileNames, options, hostOf(options));
}

/** A typed rule as one that reports a promise nobody waits for: it asks the compiler what `close` gives back in each file. */
const floating: Rule = (file, at) => {
  const side = path.join(at.root, 'be');
  at.program ??= typedProgram(side);
  const program = at.program, checker = program.getTypeChecker(), found: { line: number; message: string }[] = [];
  const visit = (node: ts.Node): void => { if (ts.isExpressionStatement(node) && /Promise/u.test(checker.typeToString(checker.getTypeAtLocation(node.expression)))) found.push({ line: 1, message: 'nobody waits for it' }); ts.forEachChild(node, visit); };
  const source = program.getSourceFile(path.join(side, file));
  if (source !== undefined) visit(source);
  return found;
};
const TYPED: Installed = { rules: { 'x/floating': { version: '1', judge: floating } } };
const pack = (name: string, version: string, types: string | null, needs: Record<string, string> = {}): Record<string, string> => ({
  [`node_modules/${name}/package.json`]: JSON.stringify({ name, version, main: 'index.js', ...(types === null ? {} : { types: 'index.d.ts' }), dependencies: needs }),
  ...(types === null ? { [`node_modules/${name}/index.js`]: '' } : { [`node_modules/${name}/index.d.ts`]: types }),
});
const settings = (options: object): string => JSON.stringify({ compilerOptions: { module: 'esnext', moduleResolution: 'bundler', target: 'es2022', strict: true, types: [], ...options }, include: ['src'] });
const CALLS = "import { close } from 'lib';\nexport const run = (): void => { close(); };\n", gives = (type: string): string => `export declare function close(): ${type};\n`;

/** Reads a member of another file's class by its name in a string, the one way past `private`. */
const REACHES = "import { B } from './b';\nexport const run = (): void => { B.make()['go'](); };\n";
/** What a file rests on without naming it: `before` holds no fault, `after` changes what the compiler says of `src/a.ts` and leaves the file as it is. */
const SILENT: Readonly<Record<string, readonly [before: Record<string, string>, after: Record<string, string>]>> = {
  'a package that names a global for those who import nothing': [
    { 'be/tsconfig.json': settings({ types: ['lib'] }), 'be/src/a.ts': 'export const run = (box: Lib.Box): void => { box.close(); };\n', ...pack('@types/lib', '1.0.0', 'export = Lib;\nexport as namespace Lib;\ndeclare namespace Lib { interface Box { close(): void } }\n') },
    pack('@types/lib', '1.0.1', 'export = Lib;\nexport as namespace Lib;\ndeclare namespace Lib { interface Box { close(): Promise<void> } }\n'),
  ],
  'the `@types` package of an import': [{ 'be/src/a.ts': CALLS, ...pack('lib', '1.0.0', null), ...pack('@types/lib', '1.0.0', gives('void')) }, pack('@types/lib', '1.0.1', gives('Promise<void>'))],
  'a package behind the imported one': [{ 'be/src/a.ts': CALLS, ...pack('lib', '1.0.0', "export { close } from 'lib-core';\n"), ...pack('lib-core', '1.0.0', gives('void')) }, pack('lib-core', '1.0.1', gives('Promise<void>'))],
  'the declarations of the runtime, for a module of its own': [
    { 'be/tsconfig.json': settings({ types: ['node'] }), 'be/src/a.ts': "import { close } from 'node:x';\nexport const run = (): void => { close(); };\n", ...pack('@types/node', '1.0.0', "declare module 'node:x' { export function close(): void }\n") },
    pack('@types/node', '1.0.1', "declare module 'node:x' { export function close(): Promise<void> }\n"),
  ],
  'the declarations of the runtime, for a global': [
    { 'be/tsconfig.json': settings({ types: ['node'] }), 'be/src/a.ts': 'export const run = (): void => { closeAll(); };\n', ...pack('@types/node', '1.0.0', 'declare function closeAll(): void;\n') },
    pack('@types/node', '1.0.1', 'declare function closeAll(): Promise<void>;\n'),
  ],
  'a package that comes after its import': [{ 'be/src/a.ts': CALLS }, pack('lib', '1.0.0', gives('Promise<void>'))],
  'a package that adds to the types of another': [
    { 'be/src/z.ts': "import 'plug';\n", 'be/src/a.ts': "import { box } from 'lib';\nexport const run = (): void => { box.close(); };\n", ...pack('lib', '1.0.0', 'export interface Box {}\nexport declare const box: Box;\n'), ...pack('plug', '1.0.0', "import 'lib';\ndeclare module 'lib' { interface Box { close(): void } }\n") },
    pack('plug', '1.0.1', "import 'lib';\ndeclare module 'lib' { interface Box { close(): Promise<void> } }\n"),
  ],
  'the options type of a definition that states its exports by it': [
    { 'be/src/options.ts': 'export interface Options { close: () => void }\n', 'be/src/definition.ts': "import { defineConfigurableModule } from '@starci/nest-kit';\nimport type { Options } from './options';\nexport const { OPTIONS_TYPE } = defineConfigurableModule<Options>();\n",
      'be/src/a.ts': "import { OPTIONS_TYPE } from './definition';\nexport const run = (): void => { OPTIONS_TYPE.close(); };\n", ...pack('@starci/nest-kit', '1.0.0', 'export declare function defineConfigurableModule<T>(): { OPTIONS_TYPE: T };\n') },
    { 'be/src/options.ts': 'export interface Options { close: () => Promise<void> }\n' },
  ],
  'a file of a package that speaks to all, behind one that does': [
    { 'be/src/z.ts': "import 'plug';\n", 'be/src/a.ts': 'export const run = (): void => { closeAll(); };\n', ...pack('plug', '1.0.0', "import type { Close } from './close';\ndeclare global { const closeAll: Close }\n"), 'node_modules/plug/close.d.ts': 'export type Close = () => void;\n' },
    { ...pack('plug', '1.0.1', "import type { Close } from './close';\ndeclare global { const closeAll: Close }\n"), 'node_modules/plug/close.d.ts': 'export type Close = () => Promise<void>;\n' },
  ],
  'the entry a package names, with every file as it was': [
    { 'be/src/a.ts': CALLS, 'node_modules/lib/package.json': '{"name":"lib","version":"1.0.0","exports":{".":{"types":"./one.d.ts"}}}', 'node_modules/lib/one.d.ts': gives('void'), 'node_modules/lib/two.d.ts': gives('Promise<void>') },
    { 'node_modules/lib/package.json': '{"name":"lib","version":"1.0.1","exports":{".":{"types":"./two.d.ts"}}}' },
  ],
  'a file of a package that is imported by a path of its own': [
    { 'be/src/a.ts': CALLS.replace("'lib'", "'lib/deep/close'"), ...pack('lib', '1.0.0', 'export {};\n'), 'node_modules/lib/deep/close.d.ts': gives('void') },
    { ...pack('lib', '1.0.1', 'export {};\n'), 'node_modules/lib/deep/close.d.ts': gives('Promise<void>') },
  ],
  'an install of its own that comes to a package behind the imported one': [
    { 'be/src/a.ts': CALLS, ...pack('lib', '1.0.0', "export { close } from 'lib-core';\n"), ...pack('lib-core', '1.0.0', gives('void')) },
    pack('lib/node_modules/lib-core', '2.0.0', gives('Promise<void>')),
  ],
  'a file beside the side': [{ 'be/src/a.ts': "import { close } from '../../packages/kit/close';\nexport const run = (): void => { close(); };\n", 'packages/kit/close.ts': 'export const close = (): void => {};\n' }, { 'packages/kit/close.ts': 'export const close = async (): Promise<void> => {};\n' }],
  'a private member reached by its name in a string': [
    { 'be/src/b.ts': 'export class B { private go(): void {} public static make(): B { return new B(); } }\n', 'be/src/a.ts': "import { B } from './b';\nexport const run = (): void => { B.make()['go'](); };\n" },
    { 'be/src/b.ts': 'export class B { private go(): Promise<void> { return Promise.resolve(); } public static make(): B { return new B(); } }\n' },
  ],
  'a private member nobody wrote a type for': [
    { 'be/src/c.ts': 'export const act = (): void => {};\n', 'be/src/b.ts': "import { act } from './c';\nexport class B { private go() { return act(); } public static make(): B { return new B(); } }\n", 'be/src/a.ts': REACHES },
    { 'be/src/c.ts': 'export const act = async (): Promise<void> => {};\n' },
  ],
  'a private member whose type stands in another file': [
    { 'be/src/c.ts': 'export type Go = () => void;\n', 'be/src/b.ts': "import type { Go } from './c';\nexport class B { private readonly go: Go = () => undefined; public static make(): B { return new B(); } }\n", 'be/src/a.ts': REACHES },
    { 'be/src/c.ts': 'export type Go = () => Promise<void>;\n' },
  ],
  'a private member of the class it extends': [
    { 'be/src/c.ts': 'export class Base { private go(): void {} }\n', 'be/src/b.ts': "import { Base } from './c';\nexport class B extends Base { public static make(): B { return new B(); } }\n", 'be/src/a.ts': REACHES },
    { 'be/src/c.ts': 'export class Base { private go(): Promise<void> { return Promise.resolve(); } }\n' },
  ],
  'a private member the constructor declares': [
    { 'be/src/b.ts': 'export class B { private constructor(private readonly go: () => void) {} public static make(): B { return new B(() => undefined); } }\n', 'be/src/a.ts': REACHES },
    { 'be/src/b.ts': 'export class B { private constructor(private readonly go: () => Promise<void>) {} public static make(): B { return new B(async () => undefined); } }\n' },
  ],
  'a private member reached by a name only the types know': [
    { 'be/src/b.ts': 'export class B { private go(): void {} public static make(): B { return new B(); } }\n', 'be/src/a.ts': "import { B } from './b';\nconst key = 'go';\nexport const run = (): void => { B.make()[key](); };\n" },
    { 'be/src/b.ts': 'export class B { private go(): Promise<void> { return Promise.resolve(); } public static make(): B { return new B(); } }\n' },
  ],
  'a private member behind a file that hands on what it reads by a string': [
    { 'be/src/c.ts': 'export class C { private go(): () => void { return () => undefined; } public static make(): C { return new C(); } }\n', 'be/src/b.ts': "import { C } from './c';\nexport const act = () => C.make()['go']();\n", 'be/src/a.ts': "import { act } from './b';\nexport const run = (): void => { act()(); };\n" },
    { 'be/src/c.ts': 'export class C { private go(): () => Promise<void> { return async () => undefined; } public static make(): C { return new C(); } }\n' },
  ],
  'a setting of the compiler, in a config the own one extends': [
    { 'be/tsconfig.json': JSON.stringify({ extends: '@s/config/base.json', include: ['src'] }), 'node_modules/@s/config/package.json': '{"name":"@s/config","version":"1.0.0"}', 'node_modules/@s/config/base.json': settings({ paths: { made: ['./src/one'] } }).replace('"./src/one"', '"../../../be/src/one"'),
      'be/src/one.ts': 'export const close = (): void => {};\n', 'be/src/two.ts': 'export const close = async (): Promise<void> => {};\n', 'be/src/a.ts': "import { close } from 'made';\nexport const run = (): void => { close(); };\n" },
    { 'node_modules/@s/config/base.json': settings({ paths: { made: ['./src/two'] } }).replace('"./src/two"', '"../../../be/src/two"') },
  ],
};

for (const [what, [before, after]] of Object.entries(SILENT)) test(`a file is judged again when what it rests on moves: ${what}`, async (context) => {
  const world = new World(context, { 'be/tsconfig.json': settings({}), ...before });
  world.lock();
  const { records, outcome } = await world.run([], TYPED);
  assert.deepEqual(outcome.eslint.flatMap((result) => result.messages), []);
  assert.deepEqual((await world.same(records, TYPED)).asked, { whole: [], only: {} });
  for (const [file, text] of Object.entries(after)) world.write(file, text);
  world.lock();
  const second = await world.same(records, TYPED);
  assert.deepEqual(second.outcome.eslint.filter((result) => result.messages.length > 0).map((result) => path.basename(result.filePath)), ['a.ts']);
});

test('a file that reads past `private` is judged again when a type behind it moves, not when a remark or a body does', async (context) => {
  const b = (remark: string, body: string, go = 'void'): string => `export class B { // ${remark}\n  private go(): ${go} { ${body} }\n  public static make(): B { return new B(); }\n}\n`;
  const world = new World(context, { 'be/tsconfig.json': settings({}), 'be/src/c.ts': b('one', ''), 'be/src/b.ts': "import { B as Behind } from './c';\nexport class B { private go(): void { Behind.make(); } public static make(): B { return new B(); } }\n", 'be/src/a.ts': REACHES });
  const { records } = await world.run([], TYPED);
  world.write('be/src/c.ts', b('two', 'void 0;'));
  const second = await world.same(records, TYPED);
  assert.deepEqual(second.asked, { whole: ['src/c.ts'], only: {} });
  world.write('be/src/c.ts', b('two', 'void 0;', 'undefined'));
  assert.deepEqual((await world.same(second.records, TYPED)).asked, { whole: ['src/c.ts'], only: {} });
});

for (const [how, index] of Object.entries({ 'imported by nobody': null, 'behind an index': "export { act } from './c';\nexport { closer } from './aug';\n" })) test(`a type behind a declaration for the whole side judges every file, whoever imports it: ${how}`, async (context) => {
  const world = new World(context, { 'be/tsconfig.json': settings({}), 'be/src/m/c.ts': 'export const act = (): void => {};\n', 'be/src/m/close.ts': 'export type Close = () => void;\n', 'be/src/m/aug.ts': "import type { Close } from './close';\nexport const closer: number = 1;\ndeclare global { const closeAll: Close }\n", ...(index === null ? {} : { 'be/src/m/index.ts': index }), 'be/src/a.ts': index === null ? 'export const run = (): void => { closeAll(); };\n' : "import { act } from './m';\nexport const run = (): void => { act(); closeAll(); };\n" });
  const { records, outcome } = await world.run([], TYPED);
  assert.deepEqual(outcome.eslint.flatMap((result) => result.messages), []);
  world.write('be/src/m/close.ts', 'export type Close = () => Promise<void>;\n');
  const second = await world.same(records, TYPED);
  assert.deepEqual(second.outcome.eslint.filter((result) => result.messages.length > 0).map((result) => path.basename(result.filePath)), ['a.ts']);
});

/** A package of two names, a register others add to and a call; the app adds to the register, by a bare import and a block, as TypeScript wants it. */
const REGISTER = (version: string, act: string, reg = 'export interface Register { base: true }'): Record<string, string> => ({ ...pack('lib', version, "export type { Register } from './reg';\nexport { act } from './act';\n"), 'node_modules/lib/reg.d.ts': `${reg}\n`, 'node_modules/lib/act.d.ts': `export declare const act: () => ${act};\n` });
const ADDS = { 'be/tsconfig.json': settings({}), 'be/src/adds.ts': "import 'lib';\ndeclare module 'lib' { interface Register { more: true } }\n", 'be/src/a.ts': "import { act } from 'lib';\nexport const run = (): void => { act(); };\n", 'be/src/z.ts': 'export const free: number = 1;\n' };
for (const [what, next, sided] of [
  ['another name of the module moves: only its takers', REGISTER('1.0.1', 'Promise<void>'), false],
  ['the name it adds to moves: the whole side', REGISTER('1.0.1', 'void', 'export interface Register { base: true; own: true }'), true],
] as const) test(`a file that adds a name to a module of a package rests on that name, not on the module: ${what}`, async (context) => {
  const world = new World(context, { ...ADDS, ...REGISTER('1.0.0', 'void') });
  const { records } = await world.run([], TYPED);
  for (const [file, text] of Object.entries(next)) world.write(file, text);
  const second = await world.same(records, TYPED);
  assert.deepEqual(second.outcome.eslint.filter((result) => result.messages.length > 0).map((result) => path.basename(result.filePath)), sided ? [] : ['a.ts']);
  assert.equal(second.asked.whole.includes('src/z.ts'), sided);
});

test('a file that adds more than names to a module of a package rests on all of it', async (context) => {
  const world = new World(context, { ...ADDS, ...REGISTER('1.0.0', 'void'), 'be/src/adds.ts': "import 'lib';\ndeclare module 'lib' { interface Register { more: true } export { act as go } }\n" });
  const { records } = await world.run([], TYPED);
  for (const [file, text] of Object.entries(REGISTER('1.0.1', 'Promise<void>'))) world.write(file, text);
  assert.equal((await world.same(records, TYPED)).asked.whole.includes('src/z.ts'), true);
});

test('a raised package that speaks to nobody else judges the files that reach it, not the side', async (context) => {
  const world = new World(context, { 'be/tsconfig.json': settings({}), 'be/src/a.ts': CALLS, 'be/src/free.ts': 'export const free: number = 1;\n', ...pack('lib', '1.0.0', `/** as in \`declare module 'lib' { interface Box {} }\` */\n${gives('void')}`) });
  world.lock();
  const { records } = await world.run([], TYPED);
  for (const [file, text] of Object.entries(pack('lib', '1.0.1', gives('Promise<void>')))) world.write(file, text);
  world.lock();
  assert.deepEqual((await world.same(records, TYPED)).asked, { whole: ['src/a.ts'], only: {} });
});

test('a raise that leaves the declarations of a package alone judges nothing, also of a package that speaks to all', async (context) => {
  const speaks = "import type { Close } from './close';\nexport declare const own: number;\ndeclare global { const closeAll: Close }\n";
  const world = new World(context, { 'be/tsconfig.json': settings({}), 'be/src/a.ts': CALLS, 'be/src/z.ts': "import { other } from 'plug/other';\nimport 'plug';\nexport const z: number = other;\n", 'be/src/free.ts': 'export const free: number = 1;\n',
    ...pack('lib', '1.0.0', gives('void')), 'node_modules/lib/index.js': 'exports.close = () => 1;\n', 'node_modules/lib/look.css': '.a {}\n', ...pack('plug', '1.0.0', speaks), 'node_modules/plug/close.d.ts': 'export type Close = () => void;\n', 'node_modules/plug/other.d.ts': 'export declare const other: number;\n' });
  world.lock();
  const { records } = await world.run([], TYPED);
  for (const [file, text] of Object.entries({ ...pack('lib', '1.0.1', gives('void')), 'node_modules/lib/index.js': 'exports.close = () => 2;\n', 'node_modules/lib/look.css': '.b {}\n' })) world.write(file, text);
  world.lock();
  const second = await world.same(records, TYPED);
  assert.deepEqual(second.asked, { whole: [], only: {} });
  // the part of `plug` that says nothing to all moves: only the file that imports it is judged
  for (const [file, text] of Object.entries({ ...pack('plug', '1.0.1', speaks), 'node_modules/plug/other.d.ts': 'export declare const other: 1;\n' })) world.write(file, text);
  world.lock();
  assert.deepEqual((await world.same(second.records, TYPED)).asked, { whole: ['src/z.ts'], only: {} });
});

test('the line of a side says why files are judged again: the package or the rule that moved, and how many files each costs', async (context) => {
  const world = new World(context, { 'be/tsconfig.json': settings({}), 'be/src/a.ts': CALLS, 'be/src/free.ts': 'export const free: number = 1;\n', ...pack('lib', '1.0.0', gives('void')) });
  world.lock();
  const { records } = await world.run([], TYPED);
  for (const [file, text] of Object.entries(pack('lib', '1.0.1', gives('Promise<void>')))) world.write(file, text);
  world.lock();
  assert.match((await world.run(records, TYPED)).outcome.stats.reason, /^1 of 2 source files .*\(the types of an import moved \(lib\): 1\)$/u);
  const raised: Installed = { ...TYPED, rules: Object.fromEntries(Object.entries(TYPED.rules).map(([name, rule]) => [name, { ...rule, version: '2' }])) };
  assert.match((await world.run(records, raised)).outcome.stats.reason, /\(rule x\/floating moved: 1; the types of an import moved \(lib\): 1\)$/u);
});

/** A package of components behind one entry, by its declaration files; `lib` is raised by writing other ones. */
const kit = (files: Record<string, string>, version = '1.0.0'): Record<string, string> => ({
  'node_modules/lib/package.json': JSON.stringify({ name: 'lib', version, types: 'index.d.ts' }), ...Object.fromEntries(Object.entries(files).map(([file, text]) => [`node_modules/lib/${file}`, text])),
});
const KIT = {
  'index.d.ts': "export { Button } from './button';\nexport * from './toast';\nexport * from './free';\n",
  'button.d.ts': '/** Draws a button. */\nexport declare const Button: { press(): void };\n', 'toast.d.ts': 'export interface Lift { up(): void }\nexport declare const Toast: Lift;\n', 'free.d.ts': 'export declare const Free: { go(): void };\n',
};
const BUTTON = "import { Button } from 'lib';\nexport const run = (): void => { Button.press(); };\n", TOAST = "import { Toast } from 'lib';\nexport const run = (): void => { Toast.up(); };\n";
const kitWorld = async (context: TestContext, sources: Record<string, string>, before: Record<string, string>): Promise<{ world: World; records: readonly CacheRecord[]; raise: (after: Record<string, string>) => Promise<{ whole: string[]; only: Record<string, string[]> }> }> => {
  const world = new World(context, { 'be/tsconfig.json': settings({}), ...sources, ...kit(before) });
  world.lock();
  const { records } = await world.run([], TYPED);
  return { world, records, raise: async (after) => {
    for (const [file, text] of Object.entries(kit(after, '1.0.1'))) world.write(file, text);
    world.lock();
    return (await world.same(records, TYPED)).asked;
  } };
};

test('a raise judges the files that take the part of the package that moved, not every file that names the package', async (context) => {
  const { raise } = await kitWorld(context, { 'be/src/a.ts': BUTTON, 'be/src/t.ts': TOAST, 'be/src/all.ts': "import * as lib from 'lib';\nexport const run = (): void => { lib.Toast.up(); };\n", 'be/src/free.ts': "import type { Free } from 'lib';\nexport type Mine = typeof Free;\n" }, KIT);
  assert.deepEqual(await raise({ ...KIT, 'toast.d.ts': 'export interface Lift { up(): Promise<void> }\nexport declare const Toast: Lift;\n' }), { whole: ['src/all.ts', 'src/t.ts'], only: {} });
});

test('a name that comes into a package later moves the file that already asks for it', async (context) => {
  const { world, records } = await kitWorld(context, { 'be/src/a.ts': "import { Later } from 'lib';\nexport const run = (): void => { Later.up(); };\n", 'be/src/t.ts': BUTTON }, KIT);
  for (const [file, text] of Object.entries(kit({ ...KIT, 'free.d.ts': `${KIT['free.d.ts']}export declare const Later: { up(): Promise<void> };\n` }, '1.0.1'))) world.write(file, text);
  world.lock();
  const second = await world.same(records, TYPED);
  assert.deepEqual(second.asked, { whole: ['src/a.ts'], only: {} });
  assert.equal(second.outcome.eslint.flatMap((result) => result.messages).length, 1);
});

test('a name nobody can follow alone stands by its whole module, and the line of the side counts such names', async (context) => {
  const one = { ...KIT, 'index.d.ts': "import * as toast from './toast';\ndeclare namespace all { const Button: { press(): void }; const Toast: toast.Lift }\nexport = all;\n" };
  const world = new World(context, { 'be/tsconfig.json': settings({ esModuleInterop: true }), 'be/src/a.ts': BUTTON, ...kit(one) });
  world.lock();
  const { records } = await world.run([], TYPED);
  for (const [file, text] of Object.entries(kit({ ...one, ...MOVED }, '1.0.1'))) world.write(file, text);
  world.lock();
  const second = await world.same(records, TYPED);
  assert.deepEqual(second.asked, { whole: ['src/a.ts'], only: {} });
  assert.match(second.outcome.stats.reason, /; 1 of 1 names taken from packages stand by the whole module: lib$/u);
});

test('a module that only a comment of a declaration names is no part of it', async (context) => {
  const { world, records } = await kitWorld(context, { 'be/src/a.ts': BUTTON }, { ...KIT, 'button.d.ts': "/** Like `import('./toast')`. */\nexport declare const Button: { press(): void };\n" });
  for (const [file, text] of Object.entries(kit({ ...KIT, 'button.d.ts': "/** Like `import('./toast')`. */\nexport declare const Button: { press(): void };\n", ...MOVED }, '1.0.1'))) world.write(file, text);
  world.lock();
  assert.deepEqual((await world.same(records, TYPED)).asked, { whole: [], only: {} });
});

test('a raise that rewrites a remark judges nothing; a tag in a doc comment is read by rules and does', async (context) => {
  const { raise } = await kitWorld(context, { 'be/src/a.ts': BUTTON, 'be/src/t.ts': TOAST }, KIT);
  assert.deepEqual(await raise({ ...KIT, 'button.d.ts': '/**\n * Draws a button, `small` on a phone.\n */\nexport declare const Button: { press(): void };\n' }), { whole: [], only: {} });
  assert.deepEqual(await raise({ ...KIT, 'button.d.ts': '/** @deprecated Take Press. */\nexport declare const Button: { press(): void };\n' }), { whole: ['src/a.ts'], only: {} });
  // the tag may stand where the name is passed on
  assert.deepEqual(await raise({ ...KIT, 'index.d.ts': KIT['index.d.ts'].replace('export {', '/** @deprecated Take Press. */\nexport {') }), { whole: ['src/a.ts'], only: {} });
  // what looks like a remark inside a type is no remark
  const quoted = (text: string): string => `export declare const Button: { press(): void; name: \`\n/** ${text} */\n\` };\n`;
  const other = await kitWorld(context, { 'be/src/a.ts': BUTTON }, { ...KIT, 'button.d.ts': quoted('one') });
  assert.deepEqual(await other.raise({ ...KIT, 'button.d.ts': quoted('two') }), { whole: ['src/a.ts'], only: {} });
});

/** Every road by which a name leads to what moved in `toast.d.ts`, whose own text or the file it is taken from says nothing new. `after` replaces files of `before`. */
const MOVED = { 'toast.d.ts': 'export interface Lift { up(): Promise<void> }\nexport declare const Toast: Lift;\n' };
const ROADS: Readonly<Record<string, readonly [source: string, before: Record<string, string>, after?: Record<string, string>]>> = {
  'a member typed by a type of the other file': ["import { Button } from 'lib';\nexport const run = (): void => { Button.lift.up(); };\n", { 'button.d.ts': "import type { Lift } from './toast';\nexport declare const Button: { lift: Lift };\n" }],
  'a base interface, two files away': ["import { Button } from 'lib';\nexport const run = (): void => { Button.up(); };\n", { 'button.d.ts': "import type { Base } from './base';\nexport declare const Button: Base;\n", 'base.d.ts': "import type { Lift as L } from './toast';\nexport interface Base extends L { own: 1 }\n" }],
  'the type of a value of the other file': ["import { Button } from 'lib';\nexport const run = (): void => { Button.up(); };\n", { 'button.d.ts': "import { Toast } from './toast';\nexport declare const Button: typeof Toast;\n" }],
  'an import type in the middle of a type': ["import { Button } from 'lib';\nexport const run = (): void => { Button().up(); };\n", { 'button.d.ts': "export declare const Button: () => import('./toast').Lift;\n" }],
  'one name in a statement, and the whole module by an import type': ["import { Button } from 'lib';\nexport const run = (): void => { Button().up(); };\n", { 'button.d.ts': "import { plain } from './door';\nexport declare const Button: () => import('./door').Lift & typeof plain;\n", 'door.d.ts': "export { plain } from './plain';\nexport type { Lift } from './toast';\n", 'plain.d.ts': 'export declare const plain: { own: 1 };\n' }],
  'two modules that pass each other on': ["import { Toast } from 'lib';\nexport const run = (): void => { Toast.up(); };\n", { 'index.d.ts': "export * from './left';\n", 'left.d.ts': "export * from './right';\n", 'right.d.ts': "export * from './left';\nexport * from './toast';\n" }],
  'a namespace import': ["import { Button } from 'lib';\nexport const run = (): void => { Button.up(); };\n", { 'button.d.ts': "import * as toast from './toast';\nexport declare const Button: toast.Lift;\n" }],
  'another name given on the way': ["import { Raise } from 'lib';\nexport const run = (): void => { Raise.up(); };\n", { 'index.d.ts': "export { Middle as Raise } from './middle';\n", 'middle.d.ts': "import { Toast as Inner } from './toast';\nexport { Inner as Middle };\n" }],
  'a name taken under another one': ["import { Toast as T } from 'lib';\nexport const run = (): void => { T.up(); };\n", {}],
  'the default export passed on by a name': ["import { Raise } from 'lib';\nexport const run = (): void => { Raise.up(); };\n", { 'index.d.ts': "export { default as Raise } from './middle';\n", 'middle.d.ts': "import { Toast } from './toast';\nexport default Toast;\n" }],
  'a whole module passed on by a name': ["import { toasts } from 'lib';\nexport const run = (): void => { toasts.Toast.up(); };\n", { 'index.d.ts': "export * as toasts from './toast';\n" }],
  'a file of the app that passes the package on': ["import { Toast } from './door';\nexport const run = (): void => { Toast.up(); };\n", {}],
  'an entry that also speaks to every file stands whole': ["import { Button } from 'lib';\nexport const run = (): void => { Button.press(); toastAll.up(); };\n", { 'index.d.ts': "import type { Lift } from './toast';\nexport { Button } from './button';\ndeclare global { const toastAll: Lift }\n" }],
  'an entry that exports one thing as itself stands whole': ["import lib from 'lib';\nexport const run = (): void => { lib.Toast.up(); };\n", { 'index.d.ts': "import * as toast from './toast';\ndeclare const all: { Toast: toast.Lift };\nexport = all;\n" }],
  'a name of its own hides the one a star passed on': ["import { Toast } from 'lib';\nexport const run = (): void => { Toast.up(); };\n", {}, { 'index.d.ts': "export * from './toast';\nexport { Toast } from './other';\n", 'other.d.ts': 'export declare const Toast: { up(): Promise<void> };\n' }],
  'the name leads to another file': ["import { Toast } from 'lib';\nexport const run = (): void => { Toast.up(); };\n", { 'index.d.ts': "export { Toast } from './toast';\n", 'other.d.ts': 'export declare const Toast: { up(): Promise<void> };\n' }, { 'index.d.ts': "export { Toast } from './other';\n" }],
};
for (const [name, [source, before, after]] of Object.entries(ROADS)) test(`a file is judged again when a name it takes leads to what moved: ${name}`, async (context) => {
  const files = { ...KIT, ...before }, world = new World(context, { 'be/tsconfig.json': settings({ esModuleInterop: true }), 'be/src/a.ts': source, ...(source.includes('./door') ? { 'be/src/door.ts': "export { Toast } from 'lib';\n" } : {}), ...kit(files) });
  world.lock();
  const { records, outcome } = await world.run([], TYPED);
  assert.deepEqual(outcome.eslint.flatMap((result) => result.messages), []);
  for (const [file, text] of Object.entries(kit({ ...files, ...(after ?? MOVED) }, '1.0.1'))) world.write(file, text);
  world.lock();
  const second = await world.same(records, TYPED);
  assert.deepEqual(second.outcome.eslint.filter((result) => result.messages.length > 0).map((result) => path.basename(result.filePath)), ['a.ts']);
});

/** The lockfile of a raise that is pulled and not installed yet. */
const pulled = (version: string): string => JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/lib': { version, integrity: `sha512-${version}` } } });
for (const [name, recorded] of [['npm holds its record of the install', true], ['npm left no record of the install', false]] as const) test(`a raise that is pulled and judged before it is installed is judged again once it is: ${name}`, async (context) => {
  const npm = (world: World, version: string): void => { if (recorded) world.write('node_modules/.package-lock.json', pulled(version)); };
  const install = (world: World): void => { for (const [file, text] of Object.entries(pack('lib', '1.0.1', gives('Promise<void>')))) world.write(file, text); npm(world, '1.0.1'); };
  const world = new World(context, { 'be/tsconfig.json': settings({}), 'be/src/a.ts': CALLS, ...pack('lib', '1.0.0', gives('void')) });
  world.write('package-lock.json', pulled('1.0.0'));
  npm(world, '1.0.0');
  const first = await world.run([], TYPED);
  world.write('package-lock.json', pulled('1.0.1'));
  const early = await world.same(first.records, TYPED);
  assert.deepEqual(early.asked, { whole: [], only: {} });
  install(world);
  assert.deepEqual((await world.same(early.records, TYPED)).asked, { whole: ['src/a.ts'], only: {} });
  // the first run of all, on the old install under the new lockfile
  const other = new World(context, { 'be/tsconfig.json': settings({}), 'be/src/a.ts': CALLS, ...pack('lib', '1.0.0', gives('void')) });
  other.write('package-lock.json', pulled('1.0.1'));
  npm(other, '1.0.0');
  const alone = await other.run([], TYPED);
  install(other);
  assert.deepEqual((await other.same(alone.records, TYPED)).asked, { whole: ['src/a.ts'], only: {} });
});

test('a workspace package stands by what it was built to, whether its sources moved or not', async (context) => {
  const world = new World(context, { 'be/tsconfig.json': settings({}), 'be/src/a.ts': "import { close } from '../../packages/kit/dist/index';\nexport const run = (): void => { close(); };\n", 'packages/kit/package.json': '{"name":"kit","version":"1.0.0","types":"dist/index.d.ts"}', 'packages/kit/dist/index.d.ts': gives('void') });
  world.write('package-lock.json', JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/kit': { resolved: 'packages/kit', link: true }, 'packages/kit': { version: '1.0.0' } } }));
  const { records } = await world.run([], TYPED);
  world.write('packages/kit/dist/index.d.ts', gives('Promise<void>'));
  const second = await world.same(records, TYPED);
  assert.deepEqual(second.asked.whole, ['src/a.ts']);
});

test('two branches joined: an exported type nobody wrote down stands by the body it comes from', async (context) => {
  const world = new World(context, { 'be/tsconfig.json': settings({}), 'be/src/b.ts': 'export const close = () => JSON.stringify(1);\n', 'be/src/a.ts': 'export const run = (): void => {};\n' });
  const { records } = await world.run([], TYPED);
  // one branch starts to call it, the other makes it a promise behind the same emitted text
  world.write('be/src/a.ts', "import { close } from './b';\nexport const run = (): void => { close(); };\n");
  const calling = await world.same(records, TYPED);
  world.write('be/src/b.ts', 'export const close = () => Promise.resolve();\n');
  const plain = 'export const run = (): void => {};\n', called = world.text('be/src/a.ts');
  world.write('be/src/a.ts', plain);
  const promising = await world.same(records, TYPED);
  const said = (from: readonly CacheRecord[]): unknown => (from.find((record) => record.step === 'imports' && record.path === 'src/b.ts')?.data as { api?: string } | undefined)?.api;
  assert.equal(said(promising.records), said(calling.records));
  world.write('be/src/a.ts', called);
  const joined = [...promising.records.filter((record) => record.path !== 'src/a.ts'), ...calling.records.filter((record) => record.path === 'src/a.ts')];
  assert.deepEqual((await world.same(joined, TYPED)).asked.whole, ['src/a.ts']);
});

test('changing one graph reporter leaves files with only a different reporter untouched', async (context) => {
  const world = new World(context, FILES);
  const installed = { ...base(), graph: ['x/one', 'x/two'] };
  const { records } = await world.run([], installed);
  const changed = { ...base(), graph: installed.graph };
  changed.rules['x/two'] = { version: '2', judge: word('TWO', 'updated') };
  const second = await world.same(records, changed);
  assert.deepEqual(second.asked, { whole: [], only: { 'src/b.ts': ['x/two'], 'src/c.ts': ['x/two'] } });
  assert.deepEqual((await world.same(second.records, changed)).asked, { whole: [], only: {} });
});

test('retiring a rule and its cross-file declaration removes its findings without running the other rules', async (context) => {
  const world = new World(context, FILES);
  const installed: Installed = { ...base(), declared: [{ rule: 'two', kind: 'content', relativeTo: 'side', globs: ['package.json'], appliesTo: ['**/*.ts'] }] };
  const { records } = await world.run([], installed);
  const fewer = base();
  delete fewer.rules['x/two'];
  assert.deepEqual((await world.same(records, fewer)).asked, { whole: [], only: {} });
});

test('a moved program rule respects its declared paths and words and clears earlier findings outside its new scope', async (context) => {
  const world = new World(context, FILES);
  const { records } = await world.run([], base());
  const changed: Installed = { ...base(), program: ['x/two'], declared: [{ rule: 'two', kind: 'program', relativeTo: 'side', globs: [], appliesTo: ['src/a.ts', 'src/b.ts'], mentions: ['ONE'] }] };
  changed.rules['x/two'] = { version: '2', judge: (file) => file === 'src/a.ts' ? [{ line: 1, message: 'new' }] : [] };
  const first = await world.same(records, changed);
  assert.deepEqual(first.asked, { whole: [], only: { 'src/a.ts': ['x/two'], 'src/b.ts': ['x/two'], 'src/c.ts': ['x/two'] } });
  changed.rules['x/two'] = { version: '3', judge: () => [] };
  const second = await world.same(first.records, changed);
  assert.deepEqual(second.asked, { whole: [], only: { 'src/a.ts': ['x/two'] } });
  assert.deepEqual((await world.same(second.records, changed)).asked, { whole: [], only: {} });
});

test('a proven wording edit rechecks just its previous findings and preserves the other rule on the same file', async (context) => {
  const world = new World(context, FILES);
  const behavior = { 'x/two': 'a'.repeat(64) };
  const { records } = await world.run([], { ...base(), behavior });
  const edited = { ...base(), behavior };
  edited.rules['x/two'] = { version: '2', judge: word('TWO', 'new wording') };
  const result = await world.same(records, edited);
  assert.deepEqual(result.asked, { whole: [], only: { 'src/b.ts': ['x/two'], 'src/c.ts': ['x/two'] } });
  assert.deepEqual((await world.same(result.records, edited)).asked, { whole: [], only: {} });
  const legacy = await world.run([], base());
  assert.deepEqual(Object.keys((await world.same(legacy.records, edited)).asked.only).sort(), world.scope);
});

for (const name of ['tsconfig.app.json', './tsconfig.app.json', 'app']) test(`a referenced project moves the lint settings when its path is ${name}`, async (context) => {
  const file = name === 'app' ? 'be/app/tsconfig.json' : 'be/tsconfig.app.json';
  const world = new World(context, {
    'be/tsconfig.json': JSON.stringify({ files: [], references: [{ path: name }] }),
    [file]: JSON.stringify({ compilerOptions: { strict: false } }),
    'be/src/a.ts': 'export const a = 1;',
  });
  const installed: Installed = { rules: { typed: { version: 'same', judge: (_file, here) => here.text(file).includes('true') ? [{ line: 1, message: 'strict' }] : [] } } };
  world.lock();
  const first = await world.run([], installed);
  world.write(file, JSON.stringify({ compilerOptions: { strict: true } }));
  const second = await world.same(first.records, installed);
  assert.equal(second.outcome.eslint[0]?.messages.length, 1);
  const repeat = await world.same(second.records, installed);
  assert.deepEqual(repeat.asked.whole, []);
  assert.deepEqual(repeat.asked.only, {});
});

test('a scoped content reader follows its own files, including a missing candidate, and keeps escaped strings', async (context) => {
  const theme = 'be/a/brand.css';
  const world = new World(context, {
    'be/a/plain.ts': 'export const text = "hello";',
    'be/a/escaped.ts': String.raw`export const text = "t\u006fken";`,
    'be/a/view.ts': 'export const text = "token";',
    'be/b/view.ts': 'export const text = "token";',
    'be/b/brand.css': 'token',
  });
  world.lock();
  const targets = (file: string): string[] => [`${path.posix.dirname(file)}/brand.css`];
  const installed: Installed = {
    declared: [{ rule: 'theme', kind: 'content', relativeTo: 'side', globs: ['**/brand.css'], appliesTo: ['**/*.ts'], targets, mentions: ['token', '\\'] }],
    rules: { theme: { version: 'same', judge: (file, here) => {
      const input = `be/${targets(file)[0]}`;
      return !file.endsWith('plain.ts') && here.paths.includes(input) && !here.text(input).includes('token') ? [{ line: 1, message: 'missing token' }] : [];
    } } },
  };
  const first = await world.run([], installed);
  const expected = { whole: [], only: { 'a/escaped.ts': ['theme'], 'a/view.ts': ['theme'] } };
  world.write(theme, 'unrelated');
  const add = await world.same(first.records, installed);
  assert.deepEqual(add.asked, expected);
  assert.equal(add.outcome.eslint.flatMap((file) => file.messages).length, 2);
  const repeat = await world.same(add.records, installed);
  assert.deepEqual(repeat.asked, { whole: [], only: {} });
  world.write(theme, 'token');
  const fix = await world.same(repeat.records, installed);
  assert.deepEqual(fix.asked, expected);
  assert.equal(fix.outcome.eslint.flatMap((file) => file.messages).length, 0);
  fs.unlinkSync(path.join(world.root, theme));
  assert.deepEqual((await world.same(fix.records, installed)).asked, expected);
});
