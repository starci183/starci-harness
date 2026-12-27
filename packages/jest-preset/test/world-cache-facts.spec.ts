// What a green world spec stands on besides its sources (check-cache brief WORLD-SPECS.md): the install npm says it made, the images, Node, the sandbox account by
// digest; contract specs like the others; no record for a retry, a skip, a cut run or an install that is not the app's own.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
// The specs load the BUILT dist, the way jest loads the runner.
const cache: typeof import('../src/world-cache.ts') = require('../dist/world-cache.js');

const MODE = { fresh: false, named: false, partial: false };
const PINNED = `redis:7@sha256:${'a'.repeat(64)}`;

/** An app with a lock file, npm's record of the same install, a stack with one moving and one pinned image, and a contract spec of a live provider. */
function app() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'world-facts-'));
  const be = path.join(root, 'be');
  const put = (file: string, text: string): string => {
    const absolute = path.join(root, file);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, text);
    return absolute;
  };
  const install = (locked: string, installed = locked): void => {
    put('package-lock.json', JSON.stringify({ packages: { '': {}, 'node_modules/zod': { version: locked } } }));
    put('node_modules/.package-lock.json', JSON.stringify({ packages: { 'node_modules/zod': { version: installed } } }));
  };
  install('1.0.0');
  put('.starcistacks/application-stacks.yaml', 'components: {}\n');
  put('.starcistacks/dev/infra/compose/stack.yaml', `services:\n  db:\n    image: postgres:17\n  cache:\n    image: ${PINNED}\n`);
  put('be/package.json', '{}\n');
  put('be/src/tests/world/test-world.config.ts', 'export default {}\n');
  const place = put('be/src/tests/integration/orders/place.integration-spec.ts', "test('x', () => {})\n");
  const contract = put('be/src/tests/contract/pay/charge.contract-spec.ts', "const pay = useSandbox({ provider: 'pay', keys: ['PAY_SANDBOX_URL', 'PAY_SANDBOX_KEY'] })\n");
  const images = new Map([['postgres:17', 'sha256:one']]);
  const asked: string[] = [];
  const inputs = (env: Record<string, string> = {}, node?: string) => new cache.SpecInputs(be, 'p@1', null, undefined, { env, ...(node === undefined ? {} : { node }), imageId: (ref: string) => (asked.push(ref), images.get(ref)) });
  const planner = (env: Record<string, string> = {}, mode = MODE) => new cache.SpecCache(inputs(env), mode);
  const gone = (): void => fs.rmSync(root, { recursive: true, force: true });
  return { root, be, put, install, place, contract, images, asked, inputs, planner, gone };
}

const SANDBOX = { PAY_SANDBOX_URL: 'https://sandbox.pay.test', PAY_SANDBOX_KEY: 'sk_test_do_not_print' };

test('the key holds what npm says it installed, the image behind a moving tag, and the version of Node', () => {
  const made = app();
  try {
    const key = (): string => made.inputs().of(made.place, 'integration').key;
    const base = made.inputs().of(made.place, 'integration');
    assert.deepEqual(Object.keys(base.parts).sort(), ['closure', 'images', 'lock', 'sandbox', 'spec', 'stack', 'tree', 'versions', 'workspaces', 'world']);
    made.install('1.0.1');
    assert.notEqual(made.inputs().of(made.place, 'integration').parts.lock, base.parts.lock, 'another package installed');
    made.install('1.0.0');
    assert.equal(key(), base.key);
    made.images.set('postgres:17', 'sha256:two');
    assert.notEqual(made.inputs().of(made.place, 'integration').parts.images, base.parts.images, 'the tag points at another image');
    made.images.delete('postgres:17');
    assert.notEqual(key(), base.key, 'an image docker cannot name is not the image of the record');
    assert.ok(!made.asked.includes(PINNED), 'a reference pinned by digest is its own name');
    made.images.set('postgres:17', 'sha256:one');
    assert.equal(made.inputs({}, process.versions.node).of(made.place, 'integration').key, base.key);
    assert.notEqual(made.inputs({}, '1.2.3').of(made.place, 'integration').parts.versions, base.parts.versions, 'another Node');
  } finally {
    made.gone();
  }
});

test('an install that is not the lock file, or is a link to another tree, reads no record and writes none, and says why', () => {
  const made = app();
  const other = app();
  try {
    const warm = made.planner();
    warm.green(warm.plan(made.place, 'integration'), 5);
    assert.equal(made.planner().plan(made.place, 'integration').run, false);
    made.install('1.0.1', '1.0.0');
    const stale = made.planner().plan(made.place, 'integration');
    assert.deepEqual([stale.run, stale.run && stale.write], [true, false]);
    assert.match(stale.run ? stale.why : '', /not cached: node_modules\/zod is installed at 1\.0\.0, the lock file names 1\.0\.1/);
    fs.rmSync(path.join(made.root, 'node_modules'), { recursive: true, force: true });
    fs.symlinkSync(path.join(other.root, 'node_modules'), path.join(made.root, 'node_modules'), 'junction');
    const linked = made.planner().plan(made.place, 'integration');
    assert.deepEqual([linked.run, linked.run && linked.write], [true, false]);
    assert.match(linked.run ? linked.why : '', /not cached: node_modules is a link to /);
    fs.unlinkSync(path.join(made.root, 'node_modules'));
  } finally {
    made.gone();
    other.gone();
  }
});

test('a contract spec is kept like the others, on the sandbox account and address by digest only', () => {
  const made = app();
  try {
    assert.ok(cache.CACHED_KINDS.includes('contract'));
    const warm = made.planner(SANDBOX);
    const first = warm.plan(made.contract, 'contract');
    assert.deepEqual([first.run, first.run && first.write], [true, true]);
    warm.green(first, 900);
    const file = cache.recordFile(made.root, 'contract', 'be/src/tests/contract/pay/charge.contract-spec.ts');
    const text = fs.readFileSync(file, 'utf8');
    for (const value of Object.values(SANDBOX)) assert.ok(!text.includes(value) && !text.includes('sk_test'), 'no value in a record');
    const again = made.planner(SANDBOX).plan(made.contract, 'contract');
    assert.equal(again.run, false);
    assert.match(again.run ? '' : (again.record.at ?? ''), /^\d{4}-\d{2}-\d{2}$/);
    const moved = made.planner({ ...SANDBOX, PAY_SANDBOX_KEY: 'sk_test_another' }).plan(made.contract, 'contract');
    assert.equal(moved.run && moved.why, 'changed: sandbox');
    const unset = made.planner({}).plan(made.contract, 'contract');
    assert.equal(unset.run, true, 'no sandbox set up: no record answers for it');
  } finally {
    made.gone();
  }
});

test('a live provider spec whose keys cannot be read from it is never kept', () => {
  const made = app();
  try {
    const hidden = made.put('be/src/tests/contract/pay/hidden.contract-spec.ts', 'const pay = useSandbox(spec())\n');
    const plan = made.planner(SANDBOX).plan(hidden, 'contract');
    assert.deepEqual([plan.run, plan.run && plan.write], [true, false]);
    assert.match(plan.run ? plan.why : '', /live provider \(useSandbox\): its keys cannot be read from the spec/);
  } finally {
    made.gone();
  }
});

test('only a file that passed whole and at once is green: a retry, a sandbox skip and a run cut short are not', () => {
  const passed = { status: 'passed', invocations: 1 };
  const result = (over: object) => ({ numFailingTests: 0, numPassingTests: 1, numPendingTests: 0, testResults: [passed], ...over });
  const of = (value: unknown, sandboxed = false, cut = false): string => cache.verdictOf(value as never, { sandboxed, cut });
  assert.equal(of(result({})), 'green');
  assert.equal(of(result({ numFailingTests: 1 })), 'red');
  assert.equal(of(undefined), 'red');
  assert.equal(of(result({ testExecError: { message: 'x' } })), 'red');
  assert.equal(of(result({ testResults: [passed, { status: 'passed', invocations: 2 }] })), 'red', 'red and then green in the same run');
  assert.equal(of(result({ numPassingTests: 0, numPendingTests: 3 }), true), 'skipped');
  assert.equal(of(result({ numPendingTests: 1 }), true), 'skipped', 'part of a live file skipped proves no whole file');
  assert.equal(of(result({ numPendingTests: 1 })), 'green', 'a test the author skipped is in the spec itself');
  assert.equal(of(result({}), false, true), 'cut');
});

test('the report prints the date of the green run beside cached, and names a sandbox skip', () => {
  assert.equal(cache.reportLine({ spec: 'be/a.contract-spec.ts', kind: 'contract', outcome: 'cached', ms: 900, why: '', at: '2026-12-27' }), '  cached  be/a.contract-spec.ts  (green on 2026-12-27 in 900ms)');
  const skipped = { spec: 'be/b.contract-spec.ts', kind: 'contract', outcome: 'skipped' as const, ms: 10, why: 'no sandbox' };
  assert.equal(cache.reportLine(skipped), '  skipped be/b.contract-spec.ts  (no sandbox)');
  assert.equal(cache.summary([skipped]), 'starci test: 1 spec file(s), 0 ran, 0 cached, 0 failed, 1 skipped; 0ms spent, 0ms saved by the cache');
});

test('a run by folder records what ran green, as a run of the whole kind does', () => {
  const made = app();
  try {
    const byFolder = made.planner({}, { fresh: false, named: true, partial: false });
    byFolder.green(byFolder.plan(made.place, 'integration'), 3);
    assert.equal(made.planner().plan(made.place, 'integration').run, false);
  } finally {
    made.gone();
  }
});

test('a file edited while the specs ran takes the records keyed on its old content back when the run ends', () => {
  const made = app();
  try {
    const writer = made.planner();
    writer.green(writer.plan(made.place, 'integration'), 3);
    const file = cache.recordFile(made.root, 'integration', 'be/src/tests/integration/orders/place.integration-spec.ts');
    writer.settle(made.inputs());
    assert.equal(cache.readRecords(file).length, 1, 'nothing moved: the record stands');
    const again = made.planner({}, { fresh: true, named: false, partial: false });
    again.green(again.plan(made.place, 'integration'), 3);
    made.put('be/src/modules/orders.ts', 'export const orders = 1\n');
    again.settle(made.inputs());
    assert.equal(fs.existsSync(file), false);
  } finally {
    made.gone();
  }
});

test('only the images the world says it started count, and without such a list all of them do', () => {
  const made = app();
  try {
    made.put('.starcistacks/dev/infra/compose/own.yaml', 'services:\n  browser:\n    image: sample-browser:dev\n');
    made.images.set('sample-browser:dev', 'sha256:built');
    const rerun = (): boolean => made.planner().plan(made.place, 'integration').run;
    const record = (started?: readonly string[]): void => {
      const cacheRun = made.planner({}, { fresh: true, named: false, partial: false });
      cacheRun.green(cacheRun.plan(made.place, 'integration'), 3, started);
    };
    record(['postgres:17', PINNED]);
    assert.equal(rerun(), false);
    made.images.set('sample-browser:dev', 'sha256:rebuilt');
    assert.equal(rerun(), false, 'the world never starts it');
    made.images.set('postgres:17', 'sha256:moved');
    assert.equal(rerun(), true, 'the world starts it');
    made.images.set('postgres:17', 'sha256:one');
    record();
    assert.equal(rerun(), false);
    made.images.set('sample-browser:dev', 'sha256:again');
    assert.equal(rerun(), true, 'no list: every tag of the stack definition counts');
  } finally {
    made.gone();
  }
});

test('an image the world starts that no stack file names counts too', () => {
  const made = app();
  try {
    made.images.set('registry:2', 'sha256:registry');
    const cacheRun = made.planner();
    cacheRun.green(cacheRun.plan(made.place, 'integration'), 3, ['registry:2']);
    assert.equal(made.planner().plan(made.place, 'integration').run, false);
    made.images.set('registry:2', 'sha256:newer');
    assert.equal(made.planner().plan(made.place, 'integration').run, true);
  } finally {
    made.gone();
  }
});

test('test-world stands in the key by what it holds, not by its number', () => {
  const made = app();
  try {
    const world = (manifest: object, code = 'module.exports = 1\n'): string => {
      made.put('be/node_modules/@starci/test-world/package.json', JSON.stringify({ name: '@starci/test-world', ...manifest }));
      made.put('be/node_modules/@starci/test-world/dist/index.js', code);
      return made.inputs().of(made.place, 'integration').parts.versions;
    };
    const packed = world({ version: '2.1.0', starciContent: 'abc' });
    assert.equal(world({ version: '2.2.0', starciContent: 'abc' }, 'module.exports = 2\n'), packed, 'a packed package says what it ships');
    assert.notEqual(world({ version: '2.2.0', starciContent: 'def' }), packed);
    const plain = world({ version: '2.1.0' });
    assert.equal(world({ version: '2.2.0' }), plain, 'a raise that changed no file');
    assert.notEqual(world({ version: '2.1.0' }, 'module.exports = 2\n'), plain, 'the same number over other code');
  } finally {
    made.gone();
  }
});

test('a workspace package counts by every file it holds, however the app reaches it: by name, as data, or as built output', () => {
  const made = app();
  try {
    const link = (name: string, at: string): void => {
      fs.mkdirSync(path.join(made.root, 'node_modules', '@app'), { recursive: true });
      fs.symlinkSync(path.join(made.root, at), path.join(made.root, 'node_modules', '@app', name), 'junction');
    };
    const links = { 'node_modules/@app/be': { resolved: 'be', link: true }, 'node_modules/@app/proto': { resolved: 'packages/proto', link: true }, 'node_modules/@app/ui': { resolved: 'fe/packages/ui', link: true } };
    const lock = JSON.stringify({ packages: { '': {}, ...links } });
    made.put('package-lock.json', lock);
    made.put('node_modules/.package-lock.json', lock);
    for (const [file, text] of [['packages/proto/package.json', '{"name":"@app/proto"}'], ['packages/proto/src/frames.ts', 'export const v = 1\n'], ['packages/proto/seed/plan.json', '{}'], ['packages/proto/dist/frames.js', 'exports.v = 1\n'], ['fe/packages/ui/src/a.ts', 'export const a = 1\n']] as const) made.put(file, text);
    link('be', 'be');
    link('proto', 'packages/proto');
    link('ui', 'fe/packages/ui');
    const key = (): string => made.inputs().of(made.place, 'integration').key;
    assert.equal(made.inputs().installTrouble(), null);
    let before = key();
    for (const file of ['packages/proto/src/frames.ts', 'packages/proto/seed/plan.json', 'packages/proto/dist/frames.js', 'packages/proto/package.json']) {
      fs.appendFileSync(path.join(made.root, file), '\n// edited\n');
      assert.notEqual(key(), before, file);
      before = key();
    }
    made.put('packages/proto/tsconfig.tsbuildinfo', 'C:/this/machine');
    made.put('fe/packages/ui/src/a.ts', 'export const a = 2\n');
    assert.equal(key(), before, 'a front-end package nothing imports, and the compiler’s own notes, are no input');
    made.put('be/src/modules/theme.ts', "import { a } from '@app/ui'\nexport const theme = a\n");
    before = key();
    made.put('fe/packages/ui/src/a.ts', 'export const a = 3\n');
    assert.notEqual(key(), before, 'the back end imports it');
    fs.rmSync(path.join(made.be, 'src', 'modules'), { recursive: true });
    made.put('be/src/tests/integration/orders/place.integration-spec.ts', "import '@app/ui/theme'\ntest('x', () => {})\n");
    before = key();
    made.put('fe/packages/ui/src/a.ts', 'export const a = 4\n');
    assert.notEqual(key(), before, 'the spec imports it');
    for (const name of ['be', 'proto', 'ui']) fs.unlinkSync(path.join(made.root, 'node_modules', '@app', name));
  } finally {
    made.gone();
  }
});

test('a committed record holds the combined key and no digest of the sandbox account or address by itself', () => {
  const made = app();
  try {
    const warm = made.planner(SANDBOX);
    const first = warm.plan(made.contract, 'contract');
    warm.green(first, 5);
    const file = cache.recordFile(made.root, 'contract', 'be/src/tests/contract/pay/charge.contract-spec.ts');
    const [record] = cache.readRecords(file);
    assert.ok(record !== undefined && !('sandbox' in record.parts), 'the sandbox stands in the key only');
    assert.ok(first.run && first.parts !== undefined && !fs.readFileSync(file, 'utf8').includes(first.parts.sandbox));
    const moved = made.planner({ ...SANDBOX, PAY_SANDBOX_URL: 'https://other.pay.test' }).plan(made.contract, 'contract');
    assert.equal(moved.run && moved.why, 'changed: sandbox');
  } finally {
    made.gone();
  }
});

test('the preset counts itself by what it ships, not by its number', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'preset-shipped-'));
  try {
    const put = (name: string, manifest: object, code: string): string => {
      fs.mkdirSync(path.join(folder, name, 'dist'), { recursive: true });
      fs.writeFileSync(path.join(folder, name, 'package.json'), JSON.stringify({ name: '@starci/jest-preset', ...manifest }));
      fs.writeFileSync(path.join(folder, name, 'dist', 'index.js'), code);
      fs.writeFileSync(path.join(folder, name, 'CHANGELOG.md'), name);
      return cache.shippedId(path.join(folder, name));
    };
    const base = put('a', { version: '2.14.0' }, 'x\n');
    assert.equal(put('b', { version: '2.15.0' }, 'x\n'), base, 'a raise that changed nothing it runs');
    assert.notEqual(put('c', { version: '2.14.0' }, 'y\n'), base);
    assert.equal(put('d', { version: '1.0.0', starciContent: 'abc' }, 'x\n'), put('e', { version: '2.0.0', starciContent: 'abc' }, 'y\n'), 'a packed package says what it ships');
    const own: { version: string } = require('../package.json');
    assert.ok(!cache.PRESET_ID.includes(own.version), 'no version in the key');
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
