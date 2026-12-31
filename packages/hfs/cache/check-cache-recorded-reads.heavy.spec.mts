// contexts/work/lane.md: the reads of a child of the check (cache/read-recorder.mts, cache/recorded-reads.mts). What the preload cannot follow leaves the run
// without reads, and a mark names a thing whose change moves the key.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createFakeSession } from './fake-session.mjs';
import { VerdictBook, verdictKey } from './check-verdicts.mjs';
import { contentOfPackage, keyOfMarks, keyOfRun, withRecording, type Covered, type RunReads } from './recorded-reads.mjs';
import type { CacheRecord } from './types.mjs';
import { mkdtemp } from '../test/helpers/tmpdir.mjs';

function write(root: string, files: Readonly<Record<string, string>>): void {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
}

/** A file written in the very millisecond a recording starts counts as changed during the run: the recording starts in a later one. */
const nextTick = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 5); });

/** Runs `program` in an app of `files`, of which `tracked` are tracked, and answers what it read. */
async function readsOf(t: TestContext, program: string, files: Record<string, string> = {}, covered: Covered = {}, preload?: string): Promise<{ reads: RunReads; root: string }> {
  const root = mkdtemp(t, 'starci-reads-');
  const tracked = { 'run.mjs': program, ...files };
  write(root, tracked);
  const session = createFakeSession({ root, files: tracked });
  await nextTick();
  const reads = await withRecording(async (recording) => {
    const env = preload === undefined ? process.env : { ...process.env, NODE_OPTIONS: `${process.env['NODE_OPTIONS'] ?? ''} --import=data:text/javascript,${encodeURIComponent(preload)}`.trim() };
    const ran = spawnSync(process.execPath, ['run.mjs'], { cwd: root, env: recording.env(env, path.join(root, 'run.mjs')), encoding: 'utf8' });
    assert.equal(ran.status, 0, ran.stderr);
    return recording.reads(session, covered);
  });
  return { reads, root };
}
const marksOf = (reads: RunReads): readonly string[] => { assert.ok('marks' in reads, JSON.stringify(reads)); return reads.marks.filter((mark) => !mark.includes('\thfs')); };
const untraced = (reads: RunReads): string => { assert.ok('untraced' in reads, JSON.stringify(reads)); return reads.untraced; };

test('every way to read a file is seen: the plain call, a named import, a descriptor, a stream, a promise, require and a node child', async (t) => {
  const files = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'g'].map((name) => [`in/${name}.txt`, name]));
  const { reads } = await readsOf(t, `import fs, { readFileSync } from 'node:fs'; import { readFile } from 'node:fs/promises'; import { createRequire } from 'node:module'; import { spawnSync } from 'node:child_process';
fs.readFileSync('in/a.txt'); readFileSync('in/b.txt'); fs.closeSync(fs.openSync('in/c.txt', 'r')); await readFile('in/d.txt'); for await (const _ of fs.createReadStream('in/e.txt'));
createRequire(import.meta.url)('./lib/f'); spawnSync(process.execPath, ['child.mjs']);\n`, { ...files, 'lib/f.js': 'module.exports = 1;\n', 'child.mjs': "import fs from 'node:fs'; fs.readFileSync('in/g.txt');\n" });
  const marks = marksOf(reads);
  for (const file of [...Object.keys(files), 'lib/f.js', 'child.mjs', 'run.mjs']) assert.ok(marks.includes(`file\t${file}`), `${file} in ${marks.join(' ')}`);
  assert.ok(marks.includes('names\tlib') && marks.includes('names\tlib/f'), 'require left the extension open: a file that appears beside it could answer');
});

test('what the process writes itself is its own output; a file it reads and then writes leaves the run without reads', async (t) => {
  const own = await readsOf(t, "import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; fs.mkdirSync('out'); fs.writeFileSync('out/x.txt', '1'); fs.readFileSync('out/x.txt'); const at = fs.mkdtempSync(path.join(os.tmpdir(), 'own-')); fs.writeFileSync(path.join(at, 'y'), ''); fs.readFileSync(path.join(at, 'y')); fs.rmSync(at, { recursive: true });\n");
  assert.deepEqual(marksOf(own.reads).filter((mark) => mark.startsWith('file')), ['file\trun.mjs']);
  const both = await readsOf(t, "import fs from 'node:fs'; fs.writeFileSync('state.txt', fs.readFileSync('state.txt', 'utf8') + '1');\n", { 'state.txt': '0' });
  assert.match(untraced(both.reads), /^read and then written/u);
});

test('what cannot be followed leaves the run without reads', async (t) => {
  for (const [program, why] of [
    ["import cp from 'node:child_process'; cp.execSync('node --version');", /^a shell/u],
    ["import cp from 'node:child_process'; cp.spawnSync('npm', ['--version']);", /^a program: npm/u],
    ["import cp from 'node:child_process'; cp.spawnSync(process.execPath, ['--version'], { env: {} });", /^a node child without its reads/u],
    ["import { spawnSync } from 'node:child_process'; spawnSync('git', ['--version']);", /^git /u],
    ["import { Worker } from 'node:worker_threads'; new Worker('', { eval: true });", /^a worker thread/u],
    ["import fs from 'node:fs'; fs.readdir('.', { recursive: true }, () => undefined);", /^a whole tree listed/u],
    ["import fs from 'node:fs'; fs.opendir('.', { recursive: true }, (_, folder) => folder.close(() => undefined));", /^a whole tree listed/u],
    ["import net from 'node:net'; net.connect(1, '127.0.0.1').on('error', () => undefined);", /^the network/u],
    ["import dns from 'node:dns'; dns.lookup('localhost', () => undefined);", /^the network/u],
    ["import { lookup } from 'node:dns/promises'; await lookup('localhost');", /^the network/u],
    ["import dns from 'node:dns'; const resolver = new dns.Resolver(); resolver.resolve4('localhost', () => undefined); resolver.cancel();", /^the network/u],
    ["import dgram from 'node:dgram'; const socket = dgram.createSocket('udp4'); socket.send('x', 9, '127.0.0.1', () => socket.close());", /^the network/u],
  ] as const) assert.match(untraced((await readsOf(t, `${program}\n`)).reads), why, program);
  const outside = path.resolve('..', '..', 'AGENTS.md');
  assert.match(untraced((await readsOf(t, `import fs from 'node:fs'; fs.readFileSync(${JSON.stringify(outside)});\n`)).reads), /^a file outside the app and its packages/u);
});

test('a run that asked git what no key holds keeps no verdict, whatever else it did', async (t) => {
  for (const program of [
    "import { spawnSync } from 'node:child_process'; spawnSync('git', ['log', '-1']);",
    "import cp from 'node:child_process'; cp.execSync('node --version'); cp.spawnSync('git', ['log', '-1']);",
  ]) {
    const { reads } = await readsOf(t, `${program}\n`);
    assert.match(untraced(reads), /^git /u, program);
    assert.ok('unstable' in reads, program);
  }
});

test('a program that reads the text of a module it also runs is judged by that text', async (t) => {
  const { reads } = await readsOf(t, "import fs from 'node:fs'; import '@starci/kit'; fs.readFileSync('node_modules/@starci/kit/index.js');\n", KIT);
  assert.ok(marksOf(reads).includes('data\tnode_modules/@starci/kit\tindex.js'));
});

test('a file of a package, or one git does not track, that is removed or written while the run goes on leaves no record; one that was never there does no harm', async (t) => {
  const kit = 'node_modules/@starci/kit', load = `import fs from 'node:fs'; import '@starci/kit';`;
  // The change is made by the test, not the run: a file the run changes itself is refused already.
  const changed = async (program: string, change: (root: string) => void): Promise<RunReads> => {
    const root = mkdtemp(t, 'starci-reads-'), tracked = { 'run.mjs': `${load} ${program}`, ...KIT };
    write(root, tracked);
    const past = new Date(Date.now() - 60_000);
    for (const at of [`${kit}/index.js`, `${kit}/data.yaml`, `${kit}/package.json`, kit, '.']) fs.utimesSync(path.join(root, at), past, past);
    const session = createFakeSession({ root, files: { 'run.mjs': tracked['run.mjs'] } });
    await nextTick();
    return withRecording(async (recording) => {
      const ran = spawnSync(process.execPath, ['run.mjs'], { cwd: root, env: recording.env(process.env, path.join(root, 'run.mjs')), encoding: 'utf8' });
      assert.equal(ran.status, 0, ran.stderr);
      change(root);
      return recording.reads(session, {});
    });
  };
  assert.ok('marks' in await changed('', () => undefined), 'nothing moved');
  assert.ok('marks' in await changed(`try { fs.readFileSync('${kit}/more.yaml'); } catch {}`, () => undefined), 'an optional file that was never there');
  for (const file of ['index.js', 'data.yaml']) {
    const reads = await changed('', (root) => { fs.rmSync(path.join(root, kit, file)); });
    assert.equal(untraced(reads), `changed during the run: ${kit}/${file}`);
    assert.ok('unstable' in reads);
  }
  assert.match(untraced(await changed('', (root) => { fs.rmSync(path.join(root, kit), { recursive: true }); })), /^changed during the run/u);
  assert.match(untraced(await changed('', (root) => { fs.appendFileSync(path.join(root, kit, 'data.yaml'), 'b: 1\n'); })), /^changed during the run/u);
});

test('a wrapped readFileSync still distinguishes loading a module from opening its source as data', async (t) => {
  const preload = "import fs from 'node:fs'; const read = fs.readFileSync; fs.readFileSync = (...args) => read(...args);";
  const program = "import fs from 'node:fs'; import '@starci/kit';";
  const data = 'data\tnode_modules/@starci/kit\tindex.js';
  assert.ok(!marksOf((await readsOf(t, program, KIT, {}, preload)).reads).includes(data));
  const direct = await readsOf(t, `${program} fs.closeSync(fs.openSync('node_modules/@starci/kit/index.js', 'r'));`, KIT, {}, preload);
  assert.ok(marksOf(direct.reads).includes(data));
});

test('a child that did not end by itself, or that never ran, has no reads', async (t) => {
  const root = mkdtemp(t, 'starci-reads-');
  write(root, { 'run.mjs': 'process.kill(process.pid, "SIGKILL"); setInterval(() => undefined, 50);\n' });
  const session = createFakeSession({ root, files: {} });
  await nextTick();
  await withRecording(async (recording) => {
    assert.deepEqual(recording.reads(session, {}), { untraced: 'no child wrote its reads' });
    spawnSync(process.execPath, ['run.mjs'], { cwd: root, env: recording.env(process.env, path.join(root, 'run.mjs')) });
    assert.deepEqual(recording.reads(session, {}), { untraced: 'a child did not come to its own end', unstable: true });
  });
});

/** An app that loads one @starci package and one from elsewhere. */
const KIT = { 'node_modules/@starci/kit/package.json': JSON.stringify({ name: '@starci/kit', version: '1.0.0', type: 'module', exports: './index.js', dependencies: { x: '1' } }), 'node_modules/@starci/kit/index.js': "// one\nimport fs from 'node:fs';\nexport const kit = fs.readFileSync(new URL('./data.yaml', import.meta.url), 'utf8');\n", 'node_modules/@starci/kit/data.yaml': 'a: 1\n', 'node_modules/@starci/kit/other.js': 'export {};\n' };

test('a @starci package counts by the files the run reached: its version, a comment and a file nobody loaded move nothing; its code, its data and its entry do', async (t) => {
  const { reads, root } = await readsOf(t, "import '@starci/kit';\n", KIT);
  const marks = marksOf(reads);
  const key = (change: Record<string, string>): string => { write(root, { ...KIT, ...change }); return keyOfMarks(createFakeSession({ root, files: { 'run.mjs': "import '@starci/kit';\n" } }), 'base', marks); };
  const manifest = (change: object): Record<string, string> => ({ 'node_modules/@starci/kit/package.json': JSON.stringify({ ...JSON.parse(KIT['node_modules/@starci/kit/package.json']) as object, ...change }) });
  const before = key({});
  assert.equal(key(manifest({ version: '2.0.0', dependencies: { x: '2' } })), before);
  assert.equal(key({ 'node_modules/@starci/kit/index.js': KIT['node_modules/@starci/kit/index.js'].replace('// one', '// two') }), before);
  assert.equal(key({ 'node_modules/@starci/kit/other.js': 'export const other = 1;\n' }), before);
  assert.notEqual(key({ 'node_modules/@starci/kit/index.js': `${KIT['node_modules/@starci/kit/index.js']}globalThis.x = 1;\n` }), before);
  assert.notEqual(key({ 'node_modules/@starci/kit/data.yaml': 'a: 2\n' }), before);
  assert.notEqual(key(manifest({ exports: './other.js' })), before);
});

test('an installed manifest removed after an unpinned read cannot stand for a missing file', async (t) => {
  const root = mkdtemp(t, 'starci-reads-');
  const file = 'node_modules/@starci/kit/package.json';
  const helper = new URL('../runtime/scripts/lib/unpinned-manifest.mjs', import.meta.url);
  const tracked = { 'run.mjs': `import { unpinnedManifest } from ${JSON.stringify(helper.href)}; unpinnedManifest('${file}');` };
  write(root, { ...tracked, [file]: '{}' });
  const session = createFakeSession({ root, files: tracked });
  await nextTick();
  const reads = await withRecording(async (recording) => {
    const ran = spawnSync(process.execPath, ['run.mjs'], { cwd: root, env: recording.env(process.env, path.join(root, 'run.mjs')), encoding: 'utf8' });
    assert.equal(ran.status, 0, ran.stderr);
    fs.unlinkSync(path.join(root, file));
    return recording.reads(session, {});
  });
  assert.match(untraced(reads), /changed during the run/u);
  const book = new VerdictBook(session, 'project-check', true);
  const key = verdictKey(session, ['run.mjs'], {});
  for (const local of [false, true]) {
    book.put('check', key, { red: false, message: 'before' }, local);
    assert.ok(book.held('check', key, local));
    book.put('check', key, { red: false, message: 'after' }, local, reads);
    assert.equal(book.held('check', key, local), undefined);
  }
});

test('a record that names what is gone is judged again: a file a package ships no more, a package, a file of the app; so is one that names what this version cannot read', (t) => {
  const root = mkdtemp(t, 'starci-reads-');
  const kit = 'node_modules/@starci/kit', app = { 'run.mjs': '', 'helper.mjs': 'export {};\n' };
  const lock = { 'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages: { '': {}, [kit]: { version: '1.0.0' } } }) };
  write(root, { ...app, ...lock, [`${kit}/package.json`]: '{"name":"@starci/kit","version":"1.0.0"}', [`${kit}/rules/gone.mjs`]: 'export const rule = 1;\n', [`${kit}/rules/gone.d.mts`]: 'export declare const rule: 1;\n' });
  const held = (mark: string, gone: () => void): unknown => {
    const kept = createFakeSession({ root, files: app });
    const book = new VerdictBook(kept, 'project-check', true);
    const key = verdictKey(kept, ['run.mjs'], {});
    book.put('check', key, { red: false, message: '' }, false, { marks: [mark] });
    assert.ok(book.held('check', key), mark);
    book.finish();
    gone();
    // the next check reads the tree anew
    return new VerdictBook(createFakeSession({ root, files: { 'run.mjs': '' }, records: { 'check/build': kept.replaced.get('check/build') ?? [] } }), 'project-check', true).held('check', key);
  };
  const remove = (file: string) => (): void => fs.rmSync(path.join(root, file), { recursive: true });
  assert.equal(held(`code\t${kit}\trules/gone.mjs`, remove(`${kit}/rules/gone.mjs`)), undefined);
  assert.equal(held(`declared\t${kit}\trules/gone.d.mts`, remove(`${kit}/rules/gone.d.mts`)), undefined);
  assert.equal(held('file\thelper.mjs', remove('helper.mjs')), undefined);
  assert.equal(held(`package\t@starci/kit`, () => { remove(kit)(); write(root, { 'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages: { '': {} } }) }); }), undefined);
  // a rule file the installed harness ships no more, as a record of an older one names it
  const session = createFakeSession({ root, files: app });
  const known = keyOfMarks(session, 'x', []);
  for (const mark of ['code\thfs\truntime/scripts/hfs/rules/no-such-rule.mjs', 'another kind\tx']) assert.notEqual(keyOfMarks(session, 'x', [mark]), known, mark);
});

test('the key of an unfollowed run is worked out only for a check that has such a verdict', () => {
  const files = { 'run.mjs': '' }, session = createFakeSession({ files });
  const own = verdictKey(session, ['run.mjs'], {});
  let asked = 0;
  const key = { ...own, whole: () => { asked += 1; return own; } };
  const book = new VerdictBook(session, 'project-check', true);
  assert.equal(book.held('check', key), undefined);
  assert.equal(asked, 0);
  book.put('check', key, { red: true, message: 'said' });
  asked = 0;
  assert.deepEqual(book.held('check', key), { red: true, message: 'said' });
  assert.equal(asked, 1);
  assert.equal(book.held('check', { ...key, whole: () => ({ ...own, key: 'another' }) }), undefined);
});

test('a stack declaration read without its memory figures moves with everything in it but a figure; a plain read of it moves with a figure too', async (t) => {
  const file = '.starcistacks/application-stacks.yaml';
  const helper = new URL('../runtime/scripts/lib/unmeasured-stacks.mjs', import.meta.url);
  const text = (figure: string, stack = 'be'): string => `schema: x\nstacks:\n  - ${stack}\nheavyMemoryMiB:\n  eslint:\n    be: ${figure}\n`;
  const through = `import { unmeasuredStacks } from ${JSON.stringify(helper.href)}; unmeasuredStacks('${file}');`;
  const plain = `import fs from 'node:fs'; fs.readFileSync('${file}', 'utf8');`;
  const moves = async (program: string): Promise<(now: string | null) => boolean> => {
    const { reads, root } = await readsOf(t, program, { [file]: text('100') });
    const key = (now: string | null): string | null => {
      if (now === null) fs.rmSync(path.join(root, file));
      else write(root, { [file]: now });
      return keyOfMarks(createFakeSession({ root, files: { 'run.mjs': program, ...(now === null ? {} : { [file]: now }) } }), 'x', marksOf(reads));
    };
    const before = key(text('100'));
    return (now) => key(now) !== before;
  };
  const cut = await moves(through);
  assert.equal(cut(text('250')), false, 'a figure');
  assert.equal(cut(text('100', 'fe')), true, 'a stack');
  assert.equal(cut(text('none')), true, 'a block that holds more than figures');
  assert.equal(cut(null), true, 'the file is gone');
  assert.equal((await moves(plain))(text('250')), true, 'a plain read holds the whole file');
  assert.equal((await moves(`${through}\n${plain.replace('import fs', 'import raw').replace('fs.', 'raw.')}`))(text('250')), true, 'a run that reads it both ways holds the whole file');
});

test('a Grammar contract reads exports and required peers, while a raw read of the same manifest also sees a release', async (t) => {
  const file = 'node_modules/@starci/kit/package.json';
  const manifest = { name: '@starci/kit', version: '1.0.0', exports: { '.': './index.js', './theme.css': './theme.css' }, peerDependencies: { host: '1' } };
  const files = { 'package.json': JSON.stringify({ dependencies: { '@starci/kit': '1', host: '1' } }), [file]: JSON.stringify(manifest) };
  const checker = new URL('../runtime/scripts/hfs/architecture/frontend-grammar.mjs', import.meta.url);
  const program = `import { checkGrammar } from ${JSON.stringify(checker.href)};
const grammar = { package: '@starci/kit', entry: '@starci/kit', styleEntry: '@starci/kit/theme.css', consumerManifests: ['package.json'], peers: ['host'], styleSources: [] };
const findings = checkGrammar({ root: process.cwd(), frontend: { grammar } }, { workspaces: [], files: [] });
if (findings.length) throw new Error(JSON.stringify(findings));\n`;
  const { reads, root } = await readsOf(t, program, files);
  const marks = marksOf(reads);
  const key = (change: object, dependencies: Record<string, string> = { '@starci/kit': '1', host: '1' }): string => {
    const after = { ...files, 'package.json': JSON.stringify({ dependencies }), [file]: JSON.stringify({ ...manifest, ...change }) };
    write(root, after);
    return keyOfMarks(createFakeSession({ root, files: { 'run.mjs': program, ...after } }), 'base', marks);
  };
  const before = key({});
  assert.equal(key({ version: '1.0.1', gitHead: 'next', starciSource: 'next', starciContent: 'next', peerDependencies: { host: '2' } }), before);
  assert.equal(key({ starciFiles: 'next' }), before);
  assert.equal(key({}, { '@starci/kit': '2', host: '1' }), before);
  assert.notEqual(key({}, { host: '1' }), before);
  assert.notEqual(key({ name: '@starci/other' }), before);
  assert.notEqual(key({ exports: { '.': './index.js' } }), before);
  assert.notEqual(key({ peerDependencies: { other: '1' } }), before);
  assert.notEqual(key({ peerDependenciesMeta: { host: { optional: true } } }), before);
  const raw = await readsOf(t, `${program}import fs from 'node:fs'; fs.readFileSync('${file}', 'utf8');\n`, files);
  assert.ok(marksOf(raw.reads).includes('data\tnode_modules/@starci/kit\tpackage.json'));
});

test('the compiler reads a manifest to resolve through it: its pins do not count for a program, its entries do', async (t) => {
  const program = `import { createRequire } from 'node:module'; const ts = createRequire(${JSON.stringify(import.meta.url)})('typescript');
const made = ts.createProgram(['src/a.ts'], { module: ts.ModuleKind.NodeNext, noEmit: true }); made.getSemanticDiagnostics();\n`;
  const files = { 'package.json': JSON.stringify({ name: 'app', type: 'module', dependencies: { x: '1' } }), 'src/a.ts': "import { b } from './b.js';\nexport const a = b;\n", 'src/b.ts': 'export const b = 1;\n' };
  const { reads, root } = await readsOf(t, program, files);
  const marks = marksOf(reads);
  assert.ok(marks.some((mark) => mark.startsWith('scope\t')) && !marks.includes('file\tpackage.json'), marks.join(' '));
  const key = (change: Record<string, string>): string => { write(root, { ...files, ...change }); return keyOfMarks(createFakeSession({ root, files: { 'run.mjs': program, ...files, ...change } }), 'base', marks); };
  const before = key({});
  assert.equal(key({ 'package.json': JSON.stringify({ name: 'app', type: 'module', dependencies: { x: '2' } }) }), before);
  assert.notEqual(key({ 'package.json': JSON.stringify({ name: 'app', dependencies: { x: '1' } }) }), before);
  assert.notEqual(key({ 'src/b.ts': 'export const b = 2;\n' }), before);
  assert.notEqual(key({ 'src/b.d.ts': 'export const b: string;\n' }), before, 'a file that appears where the compiler looked');
});

test('a package a run asked for and did not find is one of its reads: installing it moves the key', async (t) => {
  const program = "import { createRequire } from 'node:module'; try { createRequire(import.meta.url)('late'); } catch { /* the run goes on without it */ }\n";
  for (const run of ['run.mjs', 'deep/in/run.mjs']) {
    const root = mkdtemp(t, 'starci-reads-');
    const lock = (more: Record<string, unknown>): Record<string, string> => ({ 'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages: { '': {}, ...more } }) });
    const before = { [run]: program, ...lock({}) };
    write(root, before);
    const session = createFakeSession({ root, files: before });
    await nextTick();
    const reads = await withRecording(async (recording) => {
      const ran = spawnSync(process.execPath, [run], { cwd: root, env: recording.env(process.env, path.join(root, ...run.split('/'))), encoding: 'utf8' });
      assert.equal(ran.status, 0, ran.stderr);
      return recording.reads(session, {});
    });
    assert.ok('marks' in reads, JSON.stringify(reads));
    const key = keyOfMarks(session, 'base', reads.marks);
    const after = { ...before, ...lock({ 'node_modules/late': { version: '1.0.0', integrity: 'sha512-late' } }) };
    write(root, { ...after, 'node_modules/late/package.json': JSON.stringify({ name: 'late', version: '1.0.0' }), 'node_modules/late/index.js': 'module.exports = 1;\n' });
    assert.notEqual(keyOfMarks(createFakeSession({ root, files: after }), 'base', reads.marks), key, `${run}: ${reads.marks.join(' ')}`);
  }
});

test('probing a workspace entry sees its candidates but only listing it sees an unrelated build directory', async (t) => {
  const root = mkdtemp(t, 'starci-reads-');
  const install = 'node_modules/@starci/example', folder = 'packages/example';
  const files = {
    'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages: { [install]: { link: true, resolved: folder }, [folder]: { name: '@starci/example' } } }),
    [folder + '/package.json']: JSON.stringify({ name: '@starci/example' }),
  };
  write(root, files);
  fs.mkdirSync(path.dirname(path.join(root, install)), { recursive: true });
  fs.symlinkSync(path.join(root, folder), path.join(root, install), 'junction');
  const record = async (action: string): Promise<() => string> => {
    const tracked = { ...files, 'run.mjs': "import fs from 'node:fs'; " + action + '\n' };
    write(root, tracked);
    const session = () => createFakeSession({ root, files: tracked });
    await nextTick();
    const marks = await withRecording(async (recording) => {
      const ran = spawnSync(process.execPath, ['run.mjs'], { cwd: root, env: recording.env(process.env, path.join(root, 'run.mjs')), encoding: 'utf8' });
      assert.equal(ran.status, 0, ran.stderr);
      return marksOf(recording.reads(session(), {}));
    });
    return () => keyOfMarks(session(), 'base', marks);
  };
  const probe = await record("fs.statSync('" + install + "'); fs.existsSync('" + install + "/entry'); fs.existsSync('" + install + "/index.js');");
  const list = await record("fs.readdirSync('" + install + "');");
  const missing = await record("try { await import('@starci/example/dist/start.js'); } catch { /* optional entry */ }");
  const before = probe(), listed = list();
  fs.mkdirSync(path.join(root, folder, '.turbo'));
  assert.equal(probe(), before);
  assert.notEqual(list(), listed);
  fs.mkdirSync(path.join(root, folder, 'entry'));
  const withEntry = probe();
  assert.notEqual(withEntry, before, 'the directory the run looked for appeared');
  const requireEntry = "import { createRequire } from 'node:module'; try { createRequire(import.meta.url)('@starci/example/entry'); } catch { /* optional entry */ }";
  const directory = await record(requireEntry);
  const empty = directory();
  write(root, { [folder + '/entry/index.js']: 'module.exports = 2;\n' });
  assert.notEqual(directory(), empty, 'an index file made the directory loadable');
  const resolved = await record(requireEntry);
  const viaIndex = resolved();
  write(root, { [folder + '/entry.js']: 'module.exports = 1;\n' });
  assert.notEqual(resolved(), viaIndex, 'a file now takes precedence over a directory');
  assert.notEqual(probe(), withEntry, 'a file beside the directory could answer first');
  const unresolved = missing();
  fs.mkdirSync(path.join(root, folder, 'dist'));
  const outputCreated = missing();
  assert.notEqual(outputCreated, unresolved, 'the output folder has appeared');
  write(root, { [folder + '/dist/start.js']: 'module.exports = 1;\n' });
  assert.notEqual(missing(), outputCreated, 'a previously unresolved package import starts to work');
  for (const [entry, config, target] of [
    ['@starci/example', { main: './dist/main.js' }, 'main.js'],
    ['@starci/example/feature', { exports: { './feature': './dist/feature.js' } }, 'feature.js'],
    ['@starci/example/lib/prices', { exports: { './lib/*': { default: './dist/*.js' } } }, 'prices.js'],
  ] as const) {
    files[folder + '/package.json'] = JSON.stringify({ name: '@starci/example', ...config });
    const mapped = await record("try { await import('" + entry + "'); } catch { /* optional entry */ }");
    const required = await record("import { createRequire } from 'node:module'; try { createRequire(import.meta.url)('" + entry + "'); } catch { /* optional entry */ }");
    const notBuilt = mapped(), absent = required();
    write(root, { [folder + '/dist/' + target]: 'module.exports = 1;\n' });
    assert.notEqual(mapped(), notBuilt, 'the missing target of ' + entry + ' has appeared');
    assert.notEqual(required(), absent, 'the required target of ' + entry + ' has appeared');
  }
});

test('a tree whose node_modules is a link into another tree names none of its packages: the run has no reads', async (t) => {
  const other = mkdtemp(t, 'starci-reads-');
  write(other, { 'node_modules/dep/package.json': JSON.stringify({ name: 'dep', version: '1.0.0' }), 'node_modules/dep/index.js': 'module.exports = 1;\n' });
  const root = mkdtemp(t, 'starci-reads-');
  const files = { 'run.mjs': "import 'dep';\n", 'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages: { '': {}, 'node_modules/dep': { version: '1.0.0' } } }) };
  write(root, files);
  fs.symlinkSync(path.join(other, 'node_modules'), path.join(root, 'node_modules'), 'junction');
  await nextTick();
  const reads = await withRecording(async (recording) => {
    const ran = spawnSync(process.execPath, ['run.mjs'], { cwd: root, env: recording.env(process.env, path.join(root, 'run.mjs')), encoding: 'utf8' });
    assert.equal(ran.status, 0, ran.stderr);
    return recording.reads(createFakeSession({ root, files }), {});
  });
  assert.ok('untraced' in reads, JSON.stringify(reads));
});

test('the key of a run that was not followed holds what @starci/hfs is, not which version: its number and the lockfile line that names it move nothing, another package does', (t) => {
  const root = mkdtemp(t, 'starci-reads-');
  const lock = (hfs: string, other: string): Record<string, string> => ({ 'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages: {
    '': { devDependencies: { '@starci/hfs': hfs, other } }, 'packages/a': { devDependencies: { '@starci/hfs': hfs } },
    'node_modules/@starci/hfs': { version: hfs, integrity: `sha512-h${hfs}` }, 'node_modules/other': { version: other, integrity: `sha512-o${other}` } } }) });
  const keyAt = (hfs: string, other: string): string => { const files = lock(hfs, other); write(root, files); return keyOfRun(createFakeSession({ root, files }), 'base', null); };
  const key = keyAt('1.0.0', '1.0.0');
  assert.equal(keyAt('1.0.1', '1.0.0'), key, 'a raise of the harness alone');
  assert.notEqual(keyAt('1.0.0', '1.0.1'), key, 'a raise of a package the run may have used');
});

test('what a package is: its code, its declarations and its data, not its number, its notes or its comments', (t) => {
  const root = mkdtemp(t, 'starci-reads-');
  const files = { 'package.json': JSON.stringify({ name: 'kit', version: '1.0.0', type: 'module', dependencies: { a: '1' } }), 'src/main.mjs': '// a note\nexport const a = 1;\n', 'runtime/list.yaml': 'a: 1\n', 'CHANGELOG.md': '1.0.0\n', 'src/main.d.mts': 'export declare const a: number;\n' };
  const said = (more: Record<string, string>): string => { write(root, { ...files, ...more }); return contentOfPackage(root); };
  const first = said({});
  for (const [file, text] of [['package.json', JSON.stringify({ name: 'kit', version: '1.0.1', type: 'module', dependencies: { a: '2' } })], ['src/main.mjs', '// another\nexport const a = 1;\n'], ['CHANGELOG.md', '1.0.1\n'], ['src/main.d.mts', '/** a */ export declare const a: number;\n']] as const) assert.equal(said({ [file]: text }), first, file);
  for (const [file, text] of [['src/main.mjs', 'export const a = 2;\n'], ['runtime/list.yaml', 'a: 2\n'], ['src/main.d.mts', 'export declare const a: string;\n'], ['src/new.mjs', 'export {};\n']] as const) { assert.notEqual(said({ [file]: text }), first, file); fs.rmSync(path.join(root, 'src/new.mjs'), { force: true }); }
});

test('which of a folder\'s files git ignores is held by the tracked names of that folder and the ignore files', async (t) => {
  const ask = "import { spawnSync } from 'node:child_process'; spawnSync('git', ['-C', 'packages/x', 'check-ignore', '--stdin', '-z'], { input: 'a.ts\\0' });";
  const { reads } = await readsOf(t, `${ask}\n`, { 'packages/x/a.ts': 'export {};\n' });
  assert.ok(marksOf(reads).includes('tracked\tpackages/x'), JSON.stringify(reads));
  // a path asked by argument is another question
  const other = await readsOf(t, "import { spawnSync } from 'node:child_process'; spawnSync('git', ['check-ignore', '-q', 'a.ts']);\n");
  assert.ok('unstable' in other.reads);
});

test('a module is printed once on a machine, by its own text: an edit prints that one again, and a kept record that is not what was written speaks for none', async (t) => {
  const root = mkdtemp(t, 'starci-reads-');
  const counter = globalThis as { printedModules?: number }, files = { 'package.json': '{"name":"app"}' };
  const kit = (one: string): Record<string, string> => ({ 'node_modules/kit/package.json': '{"name":"kit"}', 'node_modules/kit/one.mjs': one, 'node_modules/kit/two.mjs': '// two\nexport const two = 2;\n' });
  write(root, { ...files, ...kit('// one\nexport const one = 1;\n'), 'node_modules/typescript/package.json': '{"name":"typescript","main":"index.js"}',
    'node_modules/typescript/index.js': `const ts = require(${JSON.stringify(createRequire(import.meta.url).resolve('typescript'))});\nmodule.exports = { ...ts, createPrinter: (options) => { globalThis.printedModules += 1; return ts.createPrinter(options); } };\n` });
  let kept: readonly CacheRecord[] = [], processes = 0;
  /** The key of a run that loaded both modules, as a process of its own tells it, and how many modules it printed. */
  const ask = async (local: readonly CacheRecord[] = kept): Promise<[key: string, printed: number]> => {
    processes += 1;
    const own = await import(new URL(`./recorded-reads.mjs?process=${String(processes)}`, import.meta.url).href) as { keyOfMarks: typeof keyOfMarks };
    const session = createFakeSession({ root, files, local: { 'check/hfs': local } });
    counter.printedModules = 0;
    const key = own.keyOfMarks(session, 'base', ['code\tnode_modules/kit\tone.mjs', 'code\tnode_modules/kit\ttwo.mjs']);
    kept = session.replacedLocal.get('check/hfs') ?? local;
    return [key, counter.printedModules];
  };
  const [first, printed] = await ask();
  assert.equal(printed, 2);
  assert.deepEqual(await ask(), [first, 0]);
  write(root, kit('// another note\nexport const one = 1;\n'));
  assert.deepEqual(await ask(), [first, 1], 'a comment is printed away');
  write(root, kit('export const one = 3;\n'));
  const [edited, again] = await ask();
  assert.equal(again, 1);
  assert.notEqual(edited, first);
  const forged = kept.map((record) => ({ ...record, data: Object.fromEntries(Object.keys(record.data as object).map((key) => [key, 'forged'])) }));
  assert.deepEqual(await ask(forged), [edited, 2]);
});

test('a kept entry that names a module the checker no longer has is a miss, not a failed step', (t) => {
  const root = mkdtemp(t, 'starci-gone-'), files = { 'package.json': '{}' };
  write(root, files);
  const session = createFakeSession({ root, files }), kept = ['code\thfs\truntime/scripts/lib/gone.mjs'];
  assert.equal(keyOfMarks(session, 'base', kept), keyOfMarks(session, 'base', kept), 'the key stands still');
  assert.notEqual(keyOfMarks(session, 'base', kept), keyOfMarks(session, 'base', ['code\thfs\tcache/recorded-reads.mjs']));
});

/** Every way to walk a tree that the preload follows, as a program that does it for `tree`. */
const WALKS = [
  "fs.readdirSync('tree', { recursive: true });",
  "await fs.promises.readdir('tree', { recursive: true });",
  "fs.opendirSync('tree', { recursive: true }).closeSync();",
  "await (await fs.promises.opendir('tree', { recursive: true })).close();",
  "fs.globSync('tree/**/*.sql');",
  "await new Promise((done) => fs.glob('tree/**/*.sql', done));",
  "for await (const _ of fs.promises.glob('tree/**/*.sql'));",
  "fs.globSync('tree/a/*/*.sql');",
] as const;
const TREE = { 'tree/top.sql': '1', 'tree/a/b/deep.sql': '2' };

test('a recursive listing and each glob form list every folder they walk: a nested file that is new, deleted or renamed moves the key', async (t) => {
  for (const walk of WALKS) {
    const program = `import fs from 'node:fs'; ${walk}\n`;
    for (const strict of [false, true]) {
      const { reads, root } = await readsOf(t, program, TREE, { strict });
      const marks = marksOf(reads);
      assert.ok(marks.includes('names\ttree/a/b'), `${walk} ${marks.join(' ')}`);
      assert.equal(marks.includes('new\ttree/a/b'), strict, walk);
      if (!strict) assert.ok(!marks.some((mark) => mark.startsWith('new\t')), walk);
      else assert.equal(spawnSync('git', ['init', '-q'], { cwd: root }).status, 0);
      // without `new`, the names count tracked files and untracked sources: a .json stands for those
      const added = strict ? 'tree/a/b/more.sql' : 'tree/a/b/more.json';
      const key = (): string => keyOfMarks(createFakeSession({ root, files: { 'run.mjs': program, ...TREE } }), 'base', marks);
      const before = key();
      write(root, { [added]: '3' });
      assert.notEqual(key(), before, `new: ${walk}`);
      const withAdded = key();
      fs.renameSync(path.join(root, added), path.join(root, added.replace('more', 'other')));
      assert.notEqual(key(), withAdded, `renamed: ${walk}`);
      if (!strict) continue;
      fs.rmSync(path.join(root, added.replace('more', 'other')));
      assert.equal(key(), before, walk);
      fs.rmSync(path.join(root, 'tree/a/b/deep.sql'));
      assert.notEqual(key(), before, `deleted: ${walk}`);
    }
  }
});

test('a strict listing of what is not a folder, or is gone since, still has a key', async (t) => {
  const { reads, root } = await readsOf(t, "import fs from 'node:fs'; for (const at of ['gone', 'run.mjs']) try { fs.readdirSync(at); } catch { /* not a folder */ }\n", {}, { strict: true });
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: root }).status, 0);
  assert.ok(marksOf(reads).includes('new\tgone'));
  const key = (): string => keyOfMarks(createFakeSession({ root, files: {} }), 'base', marksOf(reads));
  const before = key();
  write(root, { 'gone/x.sql': '' });
  assert.notEqual(key(), before);
});

test('a run that was not followed still says what was seen of it', async (t) => {
  const { reads } = await readsOf(t, "import fs from 'node:fs'; import cp from 'node:child_process'; fs.readFileSync('in.txt'); cp.execSync('node --version');\n", { 'in.txt': '' });
  assert.match(untraced(reads), /^a shell/u);
  assert.ok('seen' in reads && reads.seen?.includes('file\tin.txt'), JSON.stringify(reads));
  assert.ok(!('unstable' in reads));
});

test('a strict run that opened a connection is never kept', async (t) => {
  const program = "import cp from 'node:child_process'; import net from 'node:net'; cp.execSync('node --version'); net.connect(1, '127.0.0.1').on('error', () => undefined);\n";
  const strict = (await readsOf(t, program, {}, { strict: true })).reads;
  assert.equal(untraced(strict), 'the network');
  assert.ok('unstable' in strict);
  assert.ok(!('unstable' in (await readsOf(t, program)).reads));
});

test('a glob node loaded before the preload stays unfollowed: no patch reaches its calls', async (t) => {
  const root = mkdtemp(t, 'starci-reads-');
  write(root, { 'run.mjs': "import fs from 'node:fs'; fs.globSync('*.txt');\n" });
  const early = "import fs from 'node:fs'; fs.globSync('*.txt');";
  await nextTick();
  await withRecording(async (recording) => {
    const env = recording.env(process.env, path.join(root, 'run.mjs'));
    env['NODE_OPTIONS'] = `--import=data:text/javascript,${encodeURIComponent(early)} ${env['NODE_OPTIONS'] ?? ''}`;
    const ran = spawnSync(process.execPath, ['run.mjs'], { cwd: root, env, encoding: 'utf8' });
    assert.equal(ran.status, 0, ran.stderr);
    assert.match(untraced(recording.reads(createFakeSession({ root, files: {} }), {})), /^fs\.globSync/u);
  });
});

for (const [where, files, asked, mark] of [
  ['at the root', {}, ['flag'], 'at\t.\tflag'],
  ['below a folder', { 'deep/kept.txt': '' }, ['deep/x.sql', 'deep/flag'], 'at\tdeep\tflag\tx.sql'],
] as const) {
  test(`a strict run that asked about an untracked path ${where} is judged again when it appears, whatever its name ends with`, async (t) => {
    const program = `import fs from 'node:fs'; ${asked.map((file) => `fs.existsSync('${file}');`).join(' ')}\n`;
    const { reads, root } = await readsOf(t, program, { ...files }, { strict: true });
    const [, folder, ...names] = mark.split('\t'), folded = marksOf(reads).find((one) => one.startsWith(`at\t${folder}\t`))?.split('\t') ?? [];
    for (const name of names) assert.ok(folded.includes(name), `one mark a folder, naming ${name}: ${marksOf(reads).join(' | ')}`);
    const key = (): string => keyOfMarks(createFakeSession({ root, files: { 'run.mjs': program, ...files } }), 'base', marksOf(reads));
    const before = key();
    for (const file of asked) {
      write(root, { [file]: '' });
      assert.notEqual(key(), before, file);
      fs.rmSync(path.join(root, file));
    }
    assert.ok(!marksOf((await readsOf(t, program, { ...files })).reads).some((one) => one.startsWith('at\t')), 'other runs keep their marks');
  });
}

test('a path a strict run asked about that comes before the run ends leaves no record', async (t) => {
  const root = mkdtemp(t, 'starci-reads-'), tracked = { 'run.mjs': "import fs from 'node:fs'; fs.existsSync('flag');\n" };
  write(root, tracked);
  const session = createFakeSession({ root, files: tracked });
  await nextTick();
  await withRecording(async (recording) => {
    assert.equal(spawnSync(process.execPath, ['run.mjs'], { cwd: root, env: recording.env(process.env, path.join(root, 'run.mjs')) }).status, 0);
    await nextTick();
    write(root, { flag: '' });
    assert.deepEqual(recording.reads(session, { strict: true }), { untraced: 'changed during the run: flag', unstable: true });
  });
});
