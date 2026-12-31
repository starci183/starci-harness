// The canonical spellings of the app verbs, proven through `main`: scaffold --cwd, add service|spec|image, check --staged, slot, world, lint --json --out,
// the managed hook and scripts that call them, and that an old spelling is an unknown verb or flag (exit 2, nothing written).
// The staged guard over a whole app lies in the files beside this one: canonical-app-first-commit, canonical-app-staged-index and canonical-app-managed-text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { files, git, run, scaffolded, temp } from '../test/helpers/canonical-app.mjs';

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
