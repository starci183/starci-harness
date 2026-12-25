// The two-level gate, split by cost (cache/gate-cost.mts): `app check --level dev` is the FAST level of a landing on dev and runs every static gate (the hfs rules
// without their heavy parts, the secret scan, format, db, the ui-audit list) and, of the heavy ones, types with its builds and codegen and the lane's own tests;
// it names what it skips and that it runs at the main cut; `--level full` (the default) is every gate. The managed pre-push hook routes a push of dev or a lane
// branch to the fast level and everything else (main, a release tag, another branch) to the full one.
import { nativeOrchestrate } from './fixtures/orchestrate.mts';
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { main } from './main.mjs';
import type { FamilyId } from '../cache/types.mjs';
import { CHECK_LEVELS, checkLevelOf, FAST_FAMILIES, FAST_SKIPPED, detectGrammarBump, fastLevelLine, grammarImporters, laneLintTargets, laneSpecs, runLaneLint, runLaneTests } from '../cache/fast-level.mjs';
import type { JestEnvironment } from '../cache/test-family.mjs';
import { git, push, ref, repository, ZERO } from './helpers/pre-push-fixture.mjs';
import { mkdtemp } from './helpers/tmpdir.mjs';
import { APP_CHECK_COMMAND } from '../release/gate.mjs';

const PROBE = 'the fast level reached the HFS boundary';

async function probe(t: TestContext, argv: string[]) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-fast-level-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const calls: FamilyId[][] = [];
  let err = '';
  const code = await main(['check', ...argv], {
    orchestrate: nativeOrchestrate, cwd: root, env: { STARCI_CACHE_HOME: path.join(root, 'tool-cache') }, stdout: () => {}, stderr: (text) => { err += text; },
    checkApp: ({ selected }: { selected: Set<FamilyId> }) => { calls.push([...selected]); throw new Error(PROBE); },
  });
  return { code, err, calls };
}

test('the fast level runs exactly its gates and names, first, every gate it skips and that they run at the main cut', async (t) => {
  assert.deepEqual(CHECK_LEVELS, ['full', 'dev']);
  assert.equal(checkLevelOf(undefined), 'full', 'no --level is the full level');
  assert.equal(checkLevelOf('fast'), undefined);
  const fast = await probe(t, ['--level', 'dev', '--env', 'prod']);
  assert.deepEqual(fast.calls, [[...FAST_FAMILIES]]);
  assert.deepEqual([...FAST_FAMILIES].sort(), ['db', 'format', 'hfs', 'lint', 'secrets', 'test', 'types', 'uiaudit']);
  const first = fast.err.split('\n')[0] ?? '';
  assert.equal(first, fastLevelLine(), 'the skip line is the first thing the run prints');
  for (const skipped of FAST_SKIPPED) assert.ok(first.includes(skipped), skipped);
  assert.match(first, /runs hfs rules \(structure, sync, schemas, docs paths; without the heavy parts\), format, db, secrets/u);
  assert.match(first, /heavy hfs parts \(contract-emit, machine, unused-symbol/u);
  assert.match(first, /nivoos package checks/u);
  assert.match(first, /whole-repo tests and coverage/u);
  assert.match(first, /sonar/u);
  assert.doesNotMatch(first, /design approval/u, 'the owner approval is no gate');
  assert.match(first, /run once at the main cut \(app check --level full\)/u);
});

test('the full level is the default and runs every family; the fast level refuses the flags that would change its gates', async (t) => {
  const full = await probe(t, ['--level', 'full']);
  assert.ok((full.calls[0] ?? []).includes('hfs') && (full.calls[0] ?? []).includes('uiaudit') && (full.calls[0] ?? []).includes('build'), 'full: the rule sweep, the ui audit and the CI parity families');
  assert.doesNotMatch(full.err, /--level dev \(fast\)/u);
  const plain = await probe(t, []);
  assert.deepEqual(plain.calls, full.calls, 'no --level is --level full');
  for (const flags of [['--gate', 'hfs'], ['--side', 'be'], ['--coverage-from', 'x.lcov']]) {
    const refused = await probe(t, ['--level', 'dev', ...flags]);
    assert.equal(refused.code, 2, flags.join(' '));
    assert.match(refused.err, /--level dev runs exactly the fast gates/u);
    assert.deepEqual(refused.calls, []);
  }
  assert.equal((await probe(t, ['--level', 'quick'])).code, 2);
});

const fakeJest = (closures: Record<string, string[]>, passing: readonly string[]): JestEnvironment & { ran: string[][] } => {
  const ran: string[][] = [];
  return {
    ran,
    specs: Object.keys(closures),
    configHash: 'h',
    closureOf: (spec) => closures[spec] ?? [],
    run: (specs, dir) => {
      ran.push([...specs]);
      for (const spec of specs) fs.writeFileSync(path.join(dir, `${path.basename(spec)}.json`), JSON.stringify({ spec: spec.replace(/^be\//u, ''), passed: passing.includes(spec), loaded: [], sources: {} }));
      return { status: specs.every((spec) => passing.includes(spec)) ? 0 : 1, output: '' };
    },
    readCoverage: (dir) => fs.readdirSync(dir).map((name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))),
  };
};

test("the lane's own tests: the specs its diff touches and the specs whose closure reaches a changed file, nothing else", async () => {
  const closures = { 'be/src/a.spec.ts': ['be/src/a.ts', 'be/src/shared.ts'], 'be/src/b.spec.ts': ['be/src/b.ts'], 'be/src/c.spec.ts': ['be/src/c.ts', 'be/src/shared.ts'] };
  assert.deepEqual(laneSpecs({ specs: Object.keys(closures), closureOf: (spec) => closures[spec as keyof typeof closures] }, ['be/src/b.spec.ts']), ['be/src/b.spec.ts'], 'a touched spec');
  assert.deepEqual(laneSpecs({ specs: Object.keys(closures), closureOf: (spec) => closures[spec as keyof typeof closures] }, ['be\\src\\shared.ts']), ['be/src/a.spec.ts', 'be/src/c.spec.ts'], 'the related specs of a changed module');
  assert.deepEqual(laneSpecs({ specs: Object.keys(closures), closureOf: () => [] }, []), [], 'no diff, no spec');
  const jest = fakeJest(closures, ['be/src/a.spec.ts']);
  const lane = await runLaneTests({ repoRoot: os.tmpdir(), tracked: [], changed: ['be/src/shared.ts'], jest });
  assert.deepEqual(jest.ran, [['be/src/a.spec.ts', 'be/src/c.spec.ts']], 'one run of the related specs alone, never the whole suite');
  assert.deepEqual(lane.failed, ['be/src/c.spec.ts']);
  assert.deepEqual(lane.findings.map((finding) => [finding.code, finding.path]), [['JEST_SPEC_FAILED', 'be/src/c.spec.ts']]);
  assert.match(lane.lines[0] ?? '', /ran 2 of 3 unit spec\(s\)/u);
  const none = await runLaneTests({ repoRoot: os.tmpdir(), tracked: [], changed: ['fe/app/page.tsx'], jest: fakeJest(closures, []) });
  assert.deepEqual(none.findings, []);
  assert.match(none.lines[0] ?? '', /none of 3 unit spec/u);
});

test('the pre-push hook hands the pushed refs to one check, which runs the fast level for a push of dev or a lane branch, and the full level for main, a release tag or another branch', (t) => {
  const hook = fs.readFileSync(new URL('../templates/app/hooks/husky/pre-push', import.meta.url), 'utf8').split('\n').slice(1).join('\n');
  assert.match(hook, /^STARCI_PUSH_GATE=1 node node_modules\/starci-harness\/dist\/main\.js app check --env prod --push-refs "\$refs"$/mu);
  const repo = repository(t, hook);
  for (const lines of [[ref('refs/heads/dev', repo.head, ZERO)], [ref('refs/heads/lane/x', repo.head, ZERO)], [ref('refs/heads/lane/x', repo.head, ZERO), ref('refs/heads/dev', repo.head, ZERO)]]) {
    const run = push(repo, lines);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^app check level dev, push refs: .*refs\/heads\/(dev|lane\/x)/mu, lines.map((line) => line[2]).join(' '));
    assert.doesNotMatch(run.stdout, /app check judged branch/u, 'one check pass: the full level does not run too');
  }
  for (const lines of [[ref('refs/heads/main', repo.head, ZERO), ref('refs/heads/dev', repo.head, ZERO)], [ref('refs/heads/feature/y', repo.head, ZERO)], [ref('refs/heads/lane/x', repo.head, ZERO), ref('refs/heads/feature/y', repo.head, ZERO)]]) {
    const run = push(repo, lines);
    assert.doesNotMatch(run.stdout, /app check level dev/u, lines.map((line) => line[2]).join(' '));
    if (run.status === 0) assert.match(run.stdout, /app check judged branch: .*level full/u);
  }
});

test('the pre-push hook runs no check and exits 0 when git hands it no refs (a push git rejects itself), never falling through to the full level', (t) => {
  const hook = fs.readFileSync(new URL('../templates/app/hooks/husky/pre-push', import.meta.url), 'utf8').split('\n').slice(1).join('\n');
  const repo = repository(t, hook);
  for (const input of ['', '\n', ' \n\n']) {
    const run = spawnSync('sh', [repo.hook], { cwd: repo.root, input, encoding: 'utf8', windowsHide: true, timeout: 60000 });
    assert.equal(run.error, undefined, run.error?.message);
    assert.equal(run.status, 0, run.stderr);
    assert.doesNotMatch(run.stdout, /app check/u, `no check runs for the input ${JSON.stringify(input)}`);
    assert.doesNotMatch(run.stderr, /HFS_CHECK_CACHE_UNWARMED/u);
  }
  const none = push(repo, []);
  assert.equal(none.status, 0, none.stderr);
  assert.doesNotMatch(none.stdout, /app check/u);
  const real = push(repo, [ref('refs/heads/lane/x', repo.head, ZERO)]);
  assert.match(real.stdout, /app check level dev/u, 'a push that carries a ref is still judged');
});

test('the release gate (app release, app release push judge through it or the main hook) runs the full level', () => {
  const at = APP_CHECK_COMMAND.indexOf('--level');
  assert.equal(checkLevelOf(at === -1 ? undefined : APP_CHECK_COMMAND[at + 1]), 'full');
  assert.deepEqual(APP_CHECK_COMMAND.slice(0, 6), ['npx', 'starci', 'app', 'check', '--env', 'prod']);
});

test('diff-scoped lane lint selects changed TS/TSX, changed CSS, and Grammar importers when Grammar is bumped', async (t) => {
  const files: Record<string, string> = {
    'fe/apps/web/src/a.tsx': 'import { IconTile, Button } from "@starci/grammar/common";\nexport const A = () => null;\n',
    'fe/apps/web/src/b.tsx': 'import { Badge } from "@starci/grammar/common";\nexport const B = () => null;\n',
    'fe/apps/web/src/c.tsx': 'export const C = 1;\n',
    'fe/apps/web/src/a.fragment.css': '.web-a { display: flex; }\n',
    'fe/apps/web/src/modules/api/graphql/__generated__/gql.ts': 'export const g = 1;\n',
    'be/src/app.ts': 'export const app = 1;\n',
    'fe/package.json': '{"dependencies":{"@starci/grammar":"1.0.1"}}\n',
  };
  const tracked = Object.keys(files);
  const readFile = (file: string) => files[file] ?? null;

  const plain = laneLintTargets({
    repoRoot: os.tmpdir(), tracked,
    changed: ['fe/apps/web/src/c.tsx', 'fe/apps/web/src/a.fragment.css', 'fe/apps/web/src/modules/api/graphql/__generated__/gql.ts'],
    readFile, diffOf: () => '',
  });
  assert.deepEqual(plain.eslint, ['fe/apps/web/src/c.tsx'], 'only changed TS/TSX outside __generated__');
  assert.deepEqual(plain.stylelint, ['apps/web/src/a.fragment.css'], 'changed fe CSS side-relative');
  assert.equal(plain.grammarBumped, false);

  const narrow = laneLintTargets({
    repoRoot: os.tmpdir(), tracked,
    changed: ['packages/grammar/src/core/IconTile.tsx'],
    readFile,
    diffOf: () => '+export const IconTile = () => null;\n',
  });
  assert.equal(narrow.grammarBumped, true);
  assert.deepEqual(narrow.grammarImporters, ['fe/apps/web/src/a.tsx'], 'only files importing the changed Grammar export');

  const bumped = detectGrammarBump({
    repoRoot: os.tmpdir(),
    changed: ['fe/package.json'],
    diffOf: () => '-  "@starci/grammar": "1.0.0",\n+  "@starci/grammar": "1.0.1",\n',
  });
  assert.deepEqual(bumped, { bumped: true, changedExports: 'all' });
  assert.deepEqual(grammarImporters({ repoRoot: os.tmpdir(), tracked, changedExports: 'all', readFile }), ['fe/apps/web/src/a.tsx', 'fe/apps/web/src/b.tsx']);

  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-lane-lint-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({ hfs: 3, kind: 'app', project: 'demo', sides: { be: { apps: [{ name: 'api', kind: 'api' }] }, fe: { grammar: 'core', apps: [{ name: 'web', kind: 'next' }] } } }));
  const seen: { pkg: string; args: string[]; list?: readonly string[] }[] = [];
  const lane = await runLaneLint({
    repoRoot: root, tracked,
    changed: ['fe/apps/web/src/c.tsx', 'fe/apps/web/src/a.fragment.css', 'fe/package.json'],
    readFile,
    diffOf: (file) => (file === 'fe/package.json' ? '+"@starci/grammar": "1.0.1"\n' : ''),
    scopeOf: async () => () => true,
    run: async (spec) => {
      seen.push({ pkg: spec.pkg, args: spec.args, ...(spec.list ? { list: spec.list } : {}) });
      if (spec.pkg === 'eslint') {
        return { results: (spec.list ?? []).map((f) => ({ filePath: path.join(spec.cwd, f), messages: [] })) };
      }
      return { results: [{ source: path.join(spec.cwd, 'apps/web/src/a.fragment.css'), warnings: [] }] };
    },
  });
  assert.equal(seen.length, 2, 'runs both eslint and stylelint');
  assert.ok(seen[0]?.args.includes('--max-warnings=0'), 'eslint runs error-only with --max-warnings=0');
  assert.deepEqual(seen[0]?.list, ['apps/web/src/a.tsx', 'apps/web/src/b.tsx', 'apps/web/src/c.tsx']);
  assert.deepEqual(seen[1]?.args, ['apps/web/src/a.fragment.css', '--formatter', 'json']);
  assert.match(lane.lines[0] ?? '', /lane lint: eslint 3 file\(s\), stylelint 1 file\(s\) \(includes 2 Grammar importer\(s\)\), 0 finding\(s\)/u);
});

test('the lane lint judges the unchanged files that import a signature the lane changed, and says how many', async (t) => {
  const root = fs.realpathSync(mkdtemp(t, 'hfs-lane-signature-'));
  const http = 'export function applyHttpSecurity(app: { use(handler: unknown): void }): void { app.use(null); }\n';
  const files: Record<string, string> = {
    'hfs.json': JSON.stringify({ hfs: 3, kind: 'app', project: 'demo', sides: { be: { apps: [{ name: 'api', kind: 'api' }] } } }),
    'package.json': '{}',
    'be/src/platform/http.ts': 'export function applyHttpSecurity(app: any): void { app.use(null); }\n',
    'be/src/platform/index.ts': "export * from './http';\n",
    'be/apps/api/src/main.ts': "import { applyHttpSecurity } from '../../../src/platform';\napplyHttpSecurity(JSON.parse('{}'));\n",
    'be/src/clock.ts': "import { readFileSync } from 'node:fs';\nvoid readFileSync;\n",
  };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  fs.mkdirSync(path.join(root, 'node_modules'));
  fs.symlinkSync(path.dirname(createRequire(import.meta.url).resolve('typescript/package.json')), path.join(root, 'node_modules/typescript'), 'junction');
  git(root, 'init', '-q');
  git(root, 'add', ...Object.keys(files));
  git(root, 'commit', '-q', '-m', 'base');
  fs.writeFileSync(path.join(root, 'be/src/platform/http.ts'), http);
  const linted: string[] = [];
  const lane = await runLaneLint({
    repoRoot: root, tracked: Object.keys(files), changed: ['be/src/platform/http.ts'], base: git(root, 'rev-parse', 'HEAD'), scopeOf: async () => () => true,
    run: async (spec) => {
      linted.push(...spec.list ?? []);
      return { results: (spec.list ?? []).map((file) => ({ filePath: path.join(spec.cwd, file), messages: [] })) };
    },
  });
  assert.deepEqual(lane.eslint.errors, []);
  assert.deepEqual(linted, ['apps/api/src/main.ts', 'src/platform/http.ts']);
  assert.match(lane.lines[0] ?? '', /lane lint: eslint 2 file\(s\), stylelint 0 file\(s\) \(includes 1 importer\(s\) of a changed signature\)/u);
});

test('the lane lint names ESLint only files its config lints, hands one child per workspace over at once, and is red on a scope it cannot read', async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-lane-shard-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({ hfs: 3, kind: 'app', project: 'demo', sides: { be: { apps: [{ name: 'api', kind: 'api' }] }, fe: { grammar: 'core', apps: [{ name: 'web', kind: 'next' }, { name: 'admin', kind: 'next' }] } } }));
  for (const workspace of ['fe', 'fe/apps/web', 'fe/apps/admin']) {
    fs.mkdirSync(path.join(root, workspace), { recursive: true });
    fs.writeFileSync(path.join(root, workspace, 'package.json'), '{}');
  }
  const changed = ['fe/apps/web/src/a.tsx', 'fe/apps/web/next.config.ts', 'fe/apps/admin/src/b.tsx', 'fe/apps/web/src/c.tsx', 'be/src/d.ts'];
  const lists: (readonly string[])[] = [];
  let running = 0, most = 0;
  const lane = await runLaneLint({
    repoRoot: root, tracked: changed, changed, readFile: () => null, diffOf: () => '',
    scopeOf: async ({ side }) => {
      if (side === 'be') throw new Error('no installed canon');
      return (file) => !file.endsWith('next.config.ts');
    },
    run: async (spec) => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      lists.push(spec.list ?? []);
      running -= 1;
      return { results: (spec.list ?? []).map((f) => ({ filePath: path.join(spec.cwd, f), messages: [] })) };
    },
  });
  assert.deepEqual(lists, [['apps/admin/src/b.tsx'], ['apps/web/src/a.tsx', 'apps/web/src/c.tsx']], 'one child per workspace, the file the config never selects left out');
  assert.equal(most, 2, 'the pool, not the lint, decides how many run together');
  assert.equal(lane.eslint.engine.sides['fe']?.files, 3);
  assert.deepEqual(lane.eslint.errors, ['eslint source scope is unavailable in be/: no installed canon']);
  assert.match(lane.lines[0] ?? '', /lane lint: eslint 3 file\(s\) in 2 workspace children/u);
});

test('pre-commit enforces --max-warnings=0 on every side and codegen-graphql drops the blanket eslint-disable header', () => {
  const preCommit = fs.readFileSync(new URL('../templates/app/hooks/husky/pre-commit', import.meta.url), 'utf8');
  const eslintLines = preCommit.split(/\r?\n/).filter((line) => line.includes('starci npm exec -- eslint '));
  assert.equal(eslintLines.length, 3, 'be, fe, and packages eslint lines');
  for (const line of eslintLines) assert.match(line, /--max-warnings=0/, line);
  const codegen = fs.readFileSync(new URL('../templates/app/codegen-graphql.mts.partial', import.meta.url), 'utf8');
  assert.match(codegen, /disableHeader/, 'codegen template strips the client-preset disable header');
});
