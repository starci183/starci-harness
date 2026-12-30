// The canonical spellings of the app verbs, proven through `main`: scaffold --cwd, add service|spec|image, check --staged, slot, world, lint --json --out,
// the managed hook and scripts that call them, and that an old spelling is an unknown verb or flag (exit 2, nothing written).
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { main } from '../src/main.mjs';
import { bundledPresets, renderRepo } from './index.mjs';
import { nativeCommand, orchestrateWith, outcomeStep } from '../test/fixtures/orchestrate.mts';
import { addGallerySite } from '../test/helpers/gallery-site.mjs';

const HARNESS = { version: '1.1.0-alpha.3' };
const lockedOk = (root: string) => { fs.writeFileSync(path.join(root, 'package-lock.json'), '{}\n'); return { ok: true as const }; };
const temp = (t: TestContext, prefix: string) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
/** Runs `main` and returns { code, out, err }. */
async function run(argv: string[], options: NonNullable<Parameters<typeof main>[1]> = {}) {
  let out = '';
  let err = '';
  const code = await main(argv, { harness: HARNESS, lock: lockedOk, stdout: (text) => { out += text; }, stderr: (text) => { err += text; }, ...options });
  return { code, out, err };
}
const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
const git = (cwd: string, ...args: string[]) => {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: gitEnv, windowsHide: true });
  assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
};
const files = (dir: string) => fs.readdirSync(dir, { recursive: true }).map((file) => String(file).split(path.sep).join('/')).sort();

/** A scaffolded app whose @starci/jest-preset resolves offline to the copy this package ships, so sync renders without an install. */
async function scaffolded(t: TestContext, shape: string[] = []) {
  const name = 'shop';
  const base = temp(t, 'hfs-canonical-app-');
  const created = await run(['scaffold', name, '--cwd', base, ...shape]);
  assert.equal(created.code, 0, created.err);
  const root = path.join(base, name);
  const preset = path.join(root, 'node_modules', '@starci', 'jest-preset');
  fs.mkdirSync(preset, { recursive: true });
  fs.writeFileSync(path.join(preset, 'package.json'), JSON.stringify({ name: '@starci/jest-preset', version: '0.0.0', main: 'index.cjs' }));
  fs.writeFileSync(path.join(preset, 'index.cjs'), `module.exports = { sonarExclusions: () => ${JSON.stringify(bundledPresets().sonarExclusions)} };\n`);
  return root;
}

test('scaffold creates <--cwd>/<name>', async (t) => {
  const base = temp(t, 'hfs-canonical-cwd-');
  const created = await run(['scaffold', 'shop', '--cwd', 'target'], { cwd: base });
  assert.equal(created.code, 0, created.err);
  assert.equal(created.err, '');
  assert.equal(fs.existsSync(path.join(base, 'target', 'shop', 'hfs.json')), true);
  assert.match(created.out, /next: npm ci/);
  const inline = await run(['scaffold', 'other', '--cwd=target'], { cwd: base });
  assert.equal(inline.code, 0, inline.err);
  assert.equal(fs.existsSync(path.join(base, 'target', 'other', 'hfs.json')), true);
  assert.deepEqual(files(path.join(base, 'target')).filter((file) => !file.includes('/')), ['other', 'shop']);
});

test('add image, add service and add spec run the generators and refuse what a noun does not take', async (t) => {
  const root = await scaffolded(t);
  const dockerfile = files(root).find((file) => file.endsWith('Dockerfile') && !file.includes('node_modules') && !file.startsWith('.'));
  assert.ok(dockerfile, 'the scaffold holds a Dockerfile');
  fs.rmSync(path.join(root, dockerfile));
  const first = await run(['add', 'image'], { cwd: root });
  assert.equal(first.code, 0, first.err);
  assert.equal(first.out, `created ${dockerfile}\n`);
  const second = await run(['add', 'image'], { cwd: root });
  assert.deepEqual([second.code, second.out, second.err], [0, '', ''], 'never overwrites: nothing left to write');
  const outside = await run(['add', 'service', 'fe/x', 'cart'], { cwd: root });
  assert.equal(outside.code, 2);
  assert.match(outside.err, /HFS_NEW_BACKEND_ONLY: starci app add service \| spec writes back-end services under be\//);
  const missing = await run(['add', 'spec', 'be/missing.service.ts'], { cwd: root });
  assert.equal(missing.code, 2);
  assert.doesNotMatch(missing.err, /unknown flag|usage/i);
  for (const [argv, message] of [
    [['add', 'job', 'x', '--inject', 'A=b'], 'starci app add job takes no --inject; only add service does'],
    [['add', 'image', '--inject', 'A=b'], 'starci app add image takes no --inject; only add service does'],
    [['add', 'spec', 'be/x.service.ts', '--event', 'e'], 'starci app add spec takes no --event'],
    [['add', 'service', 'be/x', 'y', '--shapes', 'a'], 'starci app add service takes no --shapes'],
    [['add', 'image', 'extra'], 'starci app add takes `service <dir> <name> [--inject ...]`, `spec <file>.service.ts` or `image`'],
  ] as [string[], string][]) {
    const result = await run(argv, { cwd: root });
    assert.equal(result.code, 2, argv.join(' '));
    assert.ok(result.err.startsWith(`starci app: ${message}\n`), `${argv.join(' ')}: ${result.err.split('\n')[0]}`);
  }
});

test('check --staged is the guard of the staged files alone', async (t) => {
  const root = temp(t, 'hfs-canonical-staged-');
  git(root, 'init', '-q', '-b', 'main');
  const clean = await run(['check', '--staged'], { cwd: root });
  assert.deepEqual([clean.code, clean.err], [0, '']);
  assert.match(clean.out, /^starci app check --staged: 0 staged file\(s\) checked, 0 finding\(s\), 0 ledger finding\(s\)\n$/);
  fs.writeFileSync(path.join(root, '.env'), 'TOKEN=abc\n');
  git(root, 'add', '-f', '.env');
  const blocked = await run(['check', '--staged'], { cwd: root });
  assert.equal(blocked.code, 1);
  assert.match(blocked.out, /\.env/);
  for (const flag of [['--json'], ['--fresh'], ['--gate', 'wiring'], ['--gate', 'hfs'], ['--shard', '1/2'], ['--coverage-from', 'x.lcov']]) {
    const refused = await run(['check', '--staged', ...flag], { cwd: root });
    assert.equal(refused.code, 2, flag.join(' '));
    assert.match(refused.err, /^starci app: starci app check --staged is the guard of the staged files alone and takes no /, flag.join(' '));
  }
  git(root, 'rm', '-q', '-f', '--cached', '.env');
  fs.writeFileSync(path.join(root, 'hfs.json'), '{}\n');
  const unreadable = await run(['check', '--staged'], { cwd: root });
  assert.equal(unreadable.code, 2, 'a declaration nobody can read renders no template: the guard stops, it does not pass');
  assert.match(unreadable.err, /^HFS_MANAGED_HFS_INVALID: /);
});

test('the first commit of a scaffolded app passes the staged guard, also where git could not make it (no user.name): every file is new, and each logic file brings its spec', async (t) => {
  for (const shape of [[], ['--contract', 'rest']]) {
    const root = await scaffolded(t, shape);
    git(root, 'checkout', '-q', '--orphan', 'unborn');
    const first = await run(['check', '--staged'], { cwd: root });
    assert.equal(first.code, 0, first.out + first.err);
    assert.ok(Number(/(\d+) staged file\(s\) checked/.exec(first.out)?.[1]) > 50, 'the whole app is staged as new');
  }
});

/** Add a synthetic regular file to the index only, leaving the rendered checkout untouched. */
function indexOnly(root: string, name: string, text: string): void {
  const blob = spawnSync('git', ['hash-object', '-w', '--stdin'], { cwd: root, env: gitEnv, input: text, encoding: 'utf8', windowsHide: true });
  assert.equal(blob.status, 0, blob.stderr);
  git(root, 'update-index', '--add', '--cacheinfo', '100644', blob.stdout.trim(), name);
}

test('the staged managed guard checks retired workflows even when absent on disk', async (t) => {
  const root = await scaffolded(t);
  const file = '.github/workflows/k3s-deploy.yml';
  assert.equal(fs.existsSync(path.join(root, file)), false);
  indexOnly(root, file, 'name: obsolete\n');
  const result = await run(['check', '--staged'], { cwd: root });
  assert.equal(result.code, 1, result.out + result.err);
  assert.ok(result.out.includes(file + ' is no longer used') && result.out.includes('index'), result.out);
  assert.equal(fs.existsSync(path.join(root, file)), false);
});

test('the staged managed guard renders the workspace inventory in the index', async (t) => {
  const root = await scaffolded(t);
  indexOnly(root, 'packages/sample/package.json', '{"name":"sample"}\n');
  indexOnly(root, 'packages/sample/src/index.ts', 'export {};\n');
  const result = await run(['check', '--staged'], { cwd: root });
  assert.equal(result.code, 1, result.out + result.err);
  assert.match(result.out, /eslint\.config\.mjs is missing/u);
  assert.ok(result.out.includes('index'), result.out);
  assert.equal(fs.existsSync(path.join(root, 'packages/sample')), false);
});

test('the staged managed guard checks the index even when only the working copy was repaired', async (t) => {
  const root = await scaffolded(t);
  // the app asked for the gallery site, so its lockfile is one of those the guard reads
  await addGallerySite(root, 'bundled');
  git(root, 'add', '--', 'fe/gallery');
  const file = '.editorconfig';
  const disk = path.join(root, file);
  const original = fs.readFileSync(disk, 'utf8');
  const fault = original.replace('indent_size = 4', 'indent_size = 8');
  assert.notEqual(fault, original);
  const checkIndex = async (name: string) => {
    const result = await run(['check', '--staged'], { cwd: root });
    assert.equal(result.code, 1, result.out + result.err);
    assert.ok(result.out.includes(name) && result.out.includes('index'), result.out);
    assert.equal(fs.readFileSync(disk, 'utf8'), original);
  };
  fs.writeFileSync(disk, fault);
  git(root, 'add', '--', file);
  fs.writeFileSync(disk, original);
  await checkIndex(file);
  git(root, 'rm', '--cached', '-f', '--', file);
  await checkIndex(file);
  git(root, 'add', '--', file);
  for (const name of ['hfs.json', '.starcistacks/application-stacks.yaml']) {
    const declaration = path.join(root, name);
    const clean = fs.readFileSync(declaration);
    fs.writeFileSync(declaration, '{}\n');
    git(root, 'add', '--', name);
    fs.writeFileSync(declaration, clean);
    await checkIndex(name);
    git(root, 'add', '--', name);
  }
  indexOnly(root, 'package.json', '{');
  await checkIndex('package.json');
  git(root, 'add', '--', 'package.json');
  const lock = 'fe/gallery/package-lock.json';
  const lockPath = path.join(root, lock);
  const originalLock = fs.existsSync(lockPath) ? fs.readFileSync(lockPath) : null;
  fs.writeFileSync(lockPath, '{}\n');
  git(root, 'add', '--', lock);
  if (originalLock) fs.writeFileSync(lockPath, originalLock);
  else fs.unlinkSync(lockPath);
  await checkIndex(lock);
  git(root, 'add', '--', lock);
  fs.writeFileSync(path.join(root, 'README.md'), fs.readFileSync(path.join(root, 'README.md'), 'utf8') + '\nLocal note.\n');
  const restored = await run(['check', '--staged'], { cwd: root });
  assert.equal(restored.code, 0, restored.out + restored.err);
});

test('the staged guard refuses a managed file that differs from its template and prints the lines to edit, and writes nothing', async (t) => {
  const root = await scaffolded(t);
  const properties = path.join(root, 'sonar-project.properties');
  const clean = await run(['check', '--staged'], { cwd: root });
  assert.equal(clean.code, 0, clean.out + clean.err);
  assert.match(clean.out, /managed files: all equal to their templates\n$/);
  const original = fs.readFileSync(properties, 'utf8');
  const wanted = /^sonar\.cpd\.exclusions=.*$/m.exec(original)?.[0] as string;
  const drifted = original.replace(wanted, 'sonar.cpd.exclusions=hand/**');
  fs.writeFileSync(properties, drifted);
  const found = await run(['check', '--staged'], { cwd: root });
  assert.equal(found.code, 1);
  assert.match(found.out, /^HFS_SONAR_CONFIG sonar-project\.properties differs from its template; apply the diff \(harness contexts\/update\/app\/take-version\.yaml\)$/m);
  assert.ok(found.out.includes(`\n      -sonar.cpd.exclusions=hand/**\n      +${wanted}\n`), found.out);
  assert.equal(fs.readFileSync(properties, 'utf8'), drifted, 'the check writes nothing');
});

/** The scaffolded app is not installed: its codegen is answered, every other child runs. */
const withoutCodegen = orchestrateWith((step) => (step.command === 'npm run' ? Promise.resolve(outcomeStep(step.id, { status: 0, signal: null, stdout: '', stderr: '' })) : nativeCommand(step)));

/** What a check printed under the finding of a managed file, with its indent taken off: the diff, or the whole text of a missing one. */
const shownFor = (out: string, file: string): string | undefined => {
  const lines = out.split('\n');
  const missing = lines.findIndex((line) => line.endsWith(` ${file} is missing; create it with the text below`));
  const start = missing < 0 ? lines.indexOf(`      --- a/${file}`) : missing + 1;
  if (start < 0) return undefined;
  const end = lines.findIndex((line, index) => index > start && !line.startsWith('      '));
  return `${lines.slice(start, end).map((line) => line.slice(6)).join('\n')}\n`;
};

test('from the printed text alone every managed file of an app is made right: the diffs apply as they stand, and a missing file is its text', async (t) => {
  const root = await scaffolded(t);
  const { targets } = await renderRepo(root, { presets: bundledPresets() });
  const whole = targets.filter((target) => target.mode === 'file' && target.content.split('\n').length > 8);
  const removed = new Set(whole.filter((_, index) => index % 5 === 0).map((target) => target.path));
  assert.ok(whole.length > 40 && removed.size > 8, 'more files than a group of findings lists');
  const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
  const right = new Map(whole.map((target) => [target.path, read(target.path)]));
  for (const { path: file } of whole) {
    if (removed.has(file)) { fs.rmSync(path.join(root, file)); continue; }
    const lines = (right.get(file) as string).split('\n');
    lines.splice(-2, 0, 'one line too many');
    lines.splice(Math.floor(lines.length / 2), 1);
    lines[0] = `${lines[0]} by hand`;
    fs.writeFileSync(path.join(root, file), lines.join('\n'));
  }
  const staged = await run(['check', '--staged'], { cwd: root });
  assert.equal(staged.code, 1, staged.err);
  const full = await run(['check', '--gate', 'hfs', '--env', 'local'], { cwd: root, presets: bundledPresets(), orchestrate: withoutCodegen });
  assert.equal(full.code, 1, full.err);
  for (const { path: file } of whole) {
    const shown = shownFor(staged.out, file);
    assert.ok(shown !== undefined, `${file} is not shown`);
    assert.equal(shownFor(full.out, file), shown, `the full check shows ${file} whole`);
    if (removed.has(file)) { fs.writeFileSync(path.join(root, file), shown); continue; }
    fs.writeFileSync(path.join(root, 'by-hand.patch'), shown);
    git(root, '-c', 'core.autocrlf=false', 'apply', 'by-hand.patch');
  }
  for (const [file, text] of right) assert.equal(read(file), text, file);
  const clean = await run(['check', '--staged'], { cwd: root });
  assert.equal(clean.code, 0, clean.out);
});

test('slot names the slot that owns a path', async (t) => {
  const root = await scaffolded(t);
  const slot = await run(['slot', 'hfs.json', '--json'], { cwd: root });
  assert.deepEqual([slot.code, slot.err], [0, '']);
  assert.equal(JSON.parse(slot.out).path, 'hfs.json');
  assert.equal((await run(['slot'], { cwd: root })).code, 2);
});

test('world dispatches up, down and status to the installed test-world cli, on any app', async (t) => {
  const base = temp(t, 'hfs-canonical-world-');
  fs.mkdirSync(path.join(base, 'app'));
  const calls: { argv: string[]; cwd: string }[] = [];
  const stackMain = async (argv: string[], io: { cwd: string }) => { calls.push({ argv, cwd: io.cwd }); return 0; };
  for (const action of ['up', 'down', 'status']) {
    const result = await run(['world', action, '--k3d', '--cwd', 'app'], { cwd: base, stackMain });
    assert.deepEqual([result.code, result.err], [0, ''], action);
  }
  assert.deepEqual(calls.map((call) => call.argv), [['up', '--k3d'], ['down', '--k3d'], ['status', '--k3d']]);
  assert.ok(calls.every((call) => call.cwd === path.join(base, 'app')));
  assert.match((await run(['world', 'logs'], { cwd: base, stackMain })).err, /starci app: starci test world takes up, down, status/);
  assert.equal(calls.length, 3);
  const none = await run(['world', 'status'], { cwd: temp(t, 'hfs-canonical-world-none-') });
  assert.equal(none.code, 2);
  assert.match(none.err, /needs @starci\/test-world installed in the app/);
});

test('an old spelling is an unknown verb or flag: exit 2, nothing written or misread', async (t) => {
  const root = await scaffolded(t);
  const properties = path.join(root, 'sonar-project.properties');
  const drifted = fs.readFileSync(properties, 'utf8').replace(/^sonar\.cpd\.exclusions=.*$/m, 'sonar.cpd.exclusions=hand/**');
  fs.writeFileSync(properties, drifted);
  const before = files(root);
  for (const argv of [['explain', 'hfs.json'], ['hygiene'], ['new', 'image'], ['sonar'], ['sonar', '--write'], ['stack', 'up'],
    ['sync'], ['sync', '--execute'], ['lint', '--format', 'json'], ['lint', '--sonar', 'r.json'], ['upgrade'],
    ['codemod'], ['scaffold', 'again', '--into', 'x']]) {
    const result = await run(argv, { cwd: root, stackMain: async () => { throw new Error('the test world must not run'); } });
    assert.equal(result.code, 2, `${argv.join(' ')}: ${result.out}${result.err}`);
  }
  assert.deepEqual(files(root), before, 'no file was created');
  assert.equal(fs.readFileSync(properties, 'utf8'), drifted, 'no removed verb writes');
});

test('the managed scripts call the current spellings', () => {
  const scripts = fs.readFileSync(new URL('../templates/app/package-scripts/package.json', import.meta.url), 'utf8');
  assert.match(scripts, /"contract:emit": "{{appBinary}} emit"/);
  assert.doesNotMatch(scripts, /test:stack|test:world/);
});
