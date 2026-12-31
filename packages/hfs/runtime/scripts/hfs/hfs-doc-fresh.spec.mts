import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CATALOG } from '../../packages/cli/src/catalog.generated.mjs';
import { checkCommand, extractCommands } from './doc-commands.mjs';
import type { CommandCatalog } from './doc-commands.mjs';
import { docFreshFindings } from './rules/doc-fresh.mjs';
import { a15Findings } from './rules/a15-findings.mjs';
import { checkRepo } from './check.mjs';
import { specPins } from '../../../test/helpers/spec-pins.mjs';

/** The context the finder reads, with the tracked files always listed. */
type DocContext = Parameters<typeof docFreshFindings>[0] & { files: string[] };

/** A rule id no catalog has, built from parts: the fixture text is data of the test, not a citation of the catalog. */
const UNKNOWN = ['R', '9', '9', '9'].join('');

// proves: HFS_DOC_PATH_MISSING
// proves: HFS_DOC_COMMAND_UNKNOWN
// proves: HFS_DOC_RULE_UNKNOWN

function fixture(t: TestContext, files: Record<string, unknown>, options: Partial<DocContext> = {}): DocContext {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-doc-fresh-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(repoRoot, file)), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, file), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return { repoRoot, files: Object.keys(files), repo: { profile: 'app' }, ...options };
}

const manifests = {
  'package.json': { name: 'demo', version: '1.2.3', scripts: { build: 'node build.mjs', lint: 'eslint .' } },
  'be/package.json': { scripts: { 'contract:emit': 'starci app emit', lint: 'eslint .' } },
  'be/apps/api/src/api.env.ts': 'import { parseDatabaseConfig } from "@modules/platform/database"; export const readApiEnv = (env: EnvSource) => ({ port: env.int("PORT"), database: parseDatabaseConfig(env) });',
  'be/src/modules/platform/database/index.ts': 'export { parseDatabaseConfig } from "./database.config";',
  'be/src/modules/platform/database/database.config.ts': 'export const parseDatabaseConfig = (source: EnvSource) => ({ url: source.secret("CORE_DB_URL") });',
  '.starcistacks/production/KEYS.md': '| Key | Meaning |\n| --- | --- |\n| `NEXT_PUBLIC_SITE_URL` | Browser origin |',
  '.starcistacks/production/infra/swarm/stack.yaml': 'services: {}',
};

const appDeclaration = () => ({ hfs: 3, kind: 'app', project: 'demo', sides: { be: { apps: [{ name: 'api', kind: 'api' }] }, fe: { apps: [{ name: 'web', kind: 'next' }] } } });

const appDocFindings = (context: DocContext) => checkRepo({ repoRoot: context.repoRoot, pins: specPins(), declaration: appDeclaration(), files: context.files, tree: false }).findings.filter((finding) => finding.code.startsWith('HFS_DOC_'));

const DOCS_SITE = { name: 'dev', stack: 'nextra', locales: ['vi', 'en'], defaultLocale: 'vi' };
const siteRepo = { profile: 'app', docsSites: [DOCS_SITE] };

test('HFS_DOC_PATH_MISSING: a page of a declared docs site cites the reader package in its code: fenced samples and inline code are not read, a page link names its page file', (t) => {
  const context = fixture(t, { ...manifests,
    'docs/dev/package.json': { scripts: { build: 'next build', dev: 'next dev' } },
    'docs/dev/content/vi/start.mdx': [
      'Mở `src/package-key.ts` rồi chạy `npm run check`. Xem [Gói](./goi) và [Gói](./goi.mdx#cau-truc).',
      '```ts',
      'import { Order } from "./objects/order.object.ts"',
      'npm run check',
      '```',
      '~~~bash',
      'cat secrets/dev.sops.yaml',
      '~~~',
    ].join('\n'),
    'docs/dev/content/vi/goi.mdx': '# Gói\n',
  }, { repo: siteRepo });
  assert.deepEqual(docFreshFindings(context).filter((finding) => finding.code.startsWith('HFS_DOC_')), []);
});

test('HFS_DOC_PATH_MISSING: a broken markdown link in a declared docs site still fails, and outside a site code paths are still read', (t) => {
  const context = fixture(t, { ...manifests,
    'docs/dev/package.json': { scripts: { build: 'next build', dev: 'next dev' } },
    'docs/dev/content/vi/start.mdx': 'Xem [trang đã xoá](./khong-con) và `src/package-key.ts`.\n```ts\nimport { X } from "./x.ts"\n```\n',
    'docs/other/guide.md': 'Load `src/package-key.ts`.',
  }, { repo: siteRepo });
  const hits = docFreshFindings(context).filter((finding) => finding.code === 'HFS_DOC_PATH_MISSING').map((finding) => `${String(finding.path)}:${String(finding.reference)}`);
  assert.deepEqual(hits.sort(), ['docs/dev/content/vi/start.mdx:./khong-con', 'docs/other/guide.md:src/package-key.ts']);
});

test(`HFS_DOC_PATH_MISSING@broken code, prose, links and stack README paths fail`, (t) => {
  const context = fixture(t, { ...manifests,
    'README.md': 'Read `.claude/fe/canon/retired.md` and [guide](docs/deleted.md#overview). Plain path be/src/retired.ts.',
    'docs/deploy.md': 'Load `secrets.env`.',
    '.starcistacks/production/README.md': 'Use [stack](infra/swarm/deleted.yaml).',
  });
  const hits = docFreshFindings(context).filter((finding) => finding.code === 'HFS_DOC_PATH_MISSING');
  assert.equal(hits.length, 5, JSON.stringify(hits));
  assert.deepEqual(new Set(hits.map((finding) => finding.path)), new Set(['README.md', 'docs/deploy.md', '.starcistacks/production/README.md']));
  assert.ok(hits.every((finding) => finding.level === 'error' && (finding.line as number) > 0));
});

test(`HFS_DOC_PATH_MISSING@current paths, relative links, directories, URLs and placeholders pass`, (t) => {
  const context = fixture(t, { ...manifests,
    'README.md': 'Use `be/`, `package.json`, `.starcistacks/production/infra/swarm/stack.yaml`. [Guide](docs/deploy.md#deploy). API `/health`, https://example.test/a/b and `apps/<app>/src/<app>.env.ts` are examples. `docs/*.md` is a family.',
    'docs/deploy.md': '[README](../README.md). Source `be/apps/api/src/api.env.ts`.',
    '.starcistacks/production/README.md': '[stack](infra/swarm/stack.yaml).',
  });
  assert.deepEqual(docFreshFindings(context).filter((finding) => finding.code === 'HFS_DOC_PATH_MISSING'), []);
});

test(`HFS_DOC_PATH_MISSING@a harness truth is no path of an app; a link to one, and a repository with contexts/ of its own, are still judged`, (t) => {
  const text = 'The verbs (`contexts/app/stack.md`, contexts/app/brand.md), a truth in contexts/ (or in contexts/app/brand.md).';
  assert.deepEqual(docFreshFindings(fixture(t, { ...manifests, 'README.md': text })), []);
  const linked = docFreshFindings(fixture(t, { ...manifests, 'README.md': '[verbs](contexts/app/stack.md)' }));
  assert.deepEqual(linked.map((finding) => finding.code), ['HFS_DOC_PATH_MISSING']);
  const own = docFreshFindings(fixture(t, { ...manifests, 'contexts/app/brand.md': 'ask: x', 'README.md': text }));
  assert.deepEqual(own.map((finding) => finding.reference), ['contexts/app/stack.md']);
});

test(`HFS_DOC_PATH_MISSING@a path the text gives to the harness is no path of an app; the same path given to nobody, or linked, is`, (t) => {
  const missing = (text: string) => docFreshFindings(fixture(t, { ...manifests, 'charts/shop/README.md': text })).map((finding) => finding.reference);
  assert.deepEqual(missing('It pushes under the ingest contract (harness `charts/probe/README.md`), see the harness\'s `charts/probe/values.yaml`.'), []);
  assert.deepEqual(missing('It pushes under the ingest contract (`charts/probe/README.md`). The harness reads `charts/gone/README.md`.'), ['charts/probe/README.md', 'charts/gone/README.md']);
  assert.deepEqual(missing('The harness [contract](charts/probe/README.md).'), ['charts/probe/README.md']);
});

test(`HFS_DOC_PATH_MISSING@a path in running text ends before its bracket, quote, comma or full stop; brackets of its own stay`, (t) => {
  const kept = { ...manifests, 'docs/guide.md': '# Guide', 'fe/app/(shop)/[id]/page.tsx': 'x' };
  const around = ['(docs/guide.md)', '(see docs/guide.md).', '[docs/guide.md]', '"docs/guide.md"', "'docs/guide.md',", 'docs/guide.md, then', 'docs/guide.md.', 'fe/app/(shop)/[id]/page.tsx.', '(fe/app/(shop)/[id])', '(fe/app/(shop))'];
  for (const text of around) assert.deepEqual(docFreshFindings(fixture(t, { ...kept, 'README.md': text })), [], text);
  for (const text of ['(docs/gone.md)', '[docs/gone.md].', '"docs/gone.md"', 'docs/gone.md,', 'docs/gone.md.']) {
    assert.deepEqual(docFreshFindings(fixture(t, { ...kept, 'README.md': text })).map((finding) => finding.reference), ['docs/gone.md'], text);
  }
});

const missingPaths = (context: DocContext) => docFreshFindings(context).filter((finding) => finding.code === 'HFS_DOC_PATH_MISSING').map((finding) => finding.reference);

test(`HFS_DOC_PATH_MISSING@a source sample, the tail of an address, a kind of file and a build folder cite no path; a dead path beside them does`, (t) => {
  const context = fixture(t, { ...manifests,
    'be/apps/api/src/orders/shape.yaml': 'parts: []',
    'README.md': [
      'Every part has a `shape.yaml` beside it, `ghost.yaml` has none. The build writes `be/dist` and be/apps/api/dist/, never `be/gone/dist`.',
      'The fields: https://vendor.example/reference/orders, .../refunds and `.../reference/rooms/`.',
      '```ts',
      'import { Order } from "../order.ts"',
      '```',
      '```sh',
      'cat be/src/retired.sh',
      '```',
      'Then `be/src/after.ts`.',
    ].join('\n'),
  });
  assert.deepEqual(missingPaths(context), ['ghost.yaml', 'be/gone/dist', 'be/src/retired.sh', 'be/src/after.ts']);
});

test(`HFS_DOC_PATH_MISSING@the README of a package npm serves shows its reader's project; a link and a path from the repository root are judged`, (t) => {
  const readme = [
    'The keys stand in `src/keys.ts`, the first flow under `src/flows/daily/`. The vendor says so under `guide/orders/`.',
    'It is tried by `be/src/retired.spec.ts` and `packages/kit/src/gone.ts`. [Guide](./guide.md), [Index](./src/index.ts).',
  ].join('\n');
  const tree = (manifest: object) => fixture(t, { ...manifests, 'packages/kit/package.json': manifest, 'packages/kit/src/index.ts': 'export {}', 'packages/kit/README.md': readme });
  const dead = ['./guide.md', 'be/src/retired.spec.ts', 'packages/kit/src/gone.ts'];
  assert.deepEqual(missingPaths(tree({ name: '@demo/kit', version: '1.0.0' })), dead);
  // a package of the app alone has no other reader: its paths are this repository's
  assert.deepEqual(missingPaths(tree({ name: '@demo/kit', version: '1.0.0', private: true })), ['src/keys.ts', 'src/flows/daily/', 'guide/orders/', ...dead]);
});

test(`HFS_DOC_PATH_MISSING@environment API expressions pass while file citations remain checked`, (t) => {
  const context = fixture(t, { ...manifests,
    'README.md': 'Read values through `process.env` or `import.meta.env`. Load `missing.env` and [file](process.env).',
  });
  const hits = docFreshFindings(context).filter((finding) => finding.code === 'HFS_DOC_PATH_MISSING');
  assert.deepEqual(hits.map((finding) => finding.reference), ['process.env', 'missing.env']);
});

test(`HFS_DOC_PATH_MISSING@only declared reports in ignored slots need no tracked output`, (t) => {
  const context = fixture(t, { ...manifests,
    'sonar-project.properties': 'sonar.javascript.lcov.reportPaths=be/coverage/lcov.info,be/src/missing.ts,unknown/lcov.info',
    'README.md': 'The test writes `be/coverage/lcov.info`. Missing `be/coverage/missing.json`, `be/src/missing.ts` and `unknown/lcov.info` remain errors.',
  });
  const hits = appDocFindings(context).filter((finding) => finding.code === 'HFS_DOC_PATH_MISSING');
  assert.deepEqual(hits.map((finding) => finding.reference), ['be/coverage/missing.json', 'be/src/missing.ts', 'unknown/lcov.info']);
  const undeclared = appDocFindings({ ...context, files: context.files.filter((file) => file !== 'sonar-project.properties') });
  assert.ok(undeclared.some((finding) => finding.reference === 'be/coverage/lcov.info'));
});

test(`HFS_DOC_COMMAND_UNKNOWN@deleted npm scripts and app verbs fail in prose and fences`, (t) => {
  const context = fixture(t, { ...manifests,
    'README.md': 'Run `npm run env-sync`. Run starci app retired.\n```sh\nstarci app missing-verb\n```',
    'be/docs/setup.md': 'Run `npm run build`.',
  });
  const hits = docFreshFindings(context).filter((finding) => finding.code === 'HFS_DOC_COMMAND_UNKNOWN');
  assert.equal(hits.length, 4, JSON.stringify(hits));
  assert.ok(hits.some((finding) => finding.path === 'be/docs/setup.md'));
});

test(`HFS_DOC_COMMAND_UNKNOWN@nearest scripts, cd, npm prefix and catalog app verbs pass`, (t) => {
  const context = fixture(t, { ...manifests,
    'README.md': 'Run `npm run build`, `npm --prefix be run contract:emit`, `npx starci app check`.\n```sh\ncd be\nnpm run contract:emit\n```\nRun `starci app secret verify --env production`.\nThe command starci app retired is removed.',
    'be/docs/setup.md': 'Run `npm run contract:emit` or starci app check --gate lint.',
  });
  assert.deepEqual(docFreshFindings(context).filter((finding) => finding.code === 'HFS_DOC_COMMAND_UNKNOWN'), []);
});

test(`HFS_DOC_COMMAND_UNKNOWN@the app verbs are the live CLI registry's (gen-catalog.mjs), not a retired runtime's`, (t) => {
  const context = fixture(t, { ...manifests, 'README.md': 'Run `starci app check --staged`.\n```sh\nstarci app missing-verb\n```' });
  const hits = docFreshFindings(context).filter((finding) => finding.code === 'HFS_DOC_COMMAND_UNKNOWN');
  assert.deepEqual(hits.map((finding) => finding.message.replace(/^.*: unknown verb /, '').replace(/;.*$/, '')), ['"app missing-verb"']);
  for (const retired of ['git', 'worker', 'gate', 'runtime', 'machine', 'work']) assert.equal(CATALOG.groups[retired], undefined, `starci ${retired} is no verb group of the CLI`);
  assert.ok(CATALOG.groups['explain']!.self, 'a one-word verb is its group\'s self');
});

// the doc check of an app judges `starci app` commands only (doc-fresh.mts commandFindings); the resolver it shares judges every group
test(`HFS_DOC_COMMAND_UNKNOWN@a group that is also a verb (starci check, starci check secrets) resolves both`, () => {
  assert.ok(CATALOG.groups['check']!.self, 'starci check is the check group\'s self');
  const text = 'Run `starci check --release`, `starci check --base origin/dev`, `starci check secrets --base origin/dev`, `starci explain lanes` and `starci check missing-verb`.';
  // the generated catalog is deeply readonly; the resolver reads a plain copy of it, as doc-fresh.mts hands it the parsed catalog
  const commands: CommandCatalog = JSON.parse(JSON.stringify(CATALOG));
  const issues = extractCommands(text).map((occurrence) => checkCommand(occurrence, commands, { strictProse: true }));
  assert.deepEqual(issues, [[], [], [], [], ['unknown verb "check missing-verb"']]);
});

test(`HFS_DOC_COMMAND_UNKNOWN@workspace commands resolve the workspace manifests`, (t) => {
  const context = fixture(t, { ...manifests,
    'package.json': { workspaces: ['fe/packages/*'], scripts: {} },
    'fe/packages/ui/package.json': { scripts: { build: 'tsc' } },
    'fe/packages/core/package.json': { scripts: { build: 'tsc' } },
    'README.md': 'Run `npm run build --workspaces`.\nRun `npm run removed --workspaces` or `npm run build`.',
  });
  const hits = docFreshFindings(context).filter((finding) => finding.code === 'HFS_DOC_COMMAND_UNKNOWN');
  assert.deepEqual(hits.map((finding) => finding.reference), ['npm run removed', 'npm run build']);
  assert.ok(hits[0]!.message.includes('fe/packages/ui/package.json'));
  assert.ok(hits[1]!.message.includes('package.json'));
  fs.writeFileSync(path.join(context.repoRoot, 'fe/packages/core/package.json'), JSON.stringify({ scripts: {} }));
  const missingWorkspace = docFreshFindings(context).filter((finding) => finding.reference === 'npm run build' && finding.line === 1);
  assert.equal(missingWorkspace.length, 1);
  assert.ok(missingWorkspace[0]!.message.includes('fe/packages/core/package.json'));
});

test(`HFS_DOC_RULE_UNKNOWN@nonexistent rule references fail`, (t) => {
  const context = fixture(t, { ...manifests, 'docs/policy.md': `Follow ${UNKNOWN} and \`${UNKNOWN}9\`.` });
  const hits = docFreshFindings(context).filter((finding) => finding.code === 'HFS_DOC_RULE_UNKNOWN');
  assert.deepEqual(hits.map((finding) => finding.reference), [UNKNOWN, `${UNKNOWN}9`]);
});

test('HFS_DOC_RULE_UNKNOWN checks the topic and name only in rule paths', (t) => {
  const context = fixture(t, { ...manifests, 'README.md': 'absent-rule, hfs/rule/repo/absent-rule and hfs/rule/fe/plaintext-secret.yaml.' });
  const hits = docFreshFindings(context).filter((finding) => finding.code === 'HFS_DOC_RULE_UNKNOWN');
  assert.deepEqual(hits.map((hit) => hit.reference), ['hfs/rule/repo/absent-rule', 'hfs/rule/fe/plaintext-secret.yaml']);
});

test(`HFS_DOC_RULE_UNKNOWN@current catalog rule ids resolve`, (t) => {
  const context = fixture(t, { ...manifests, 'README.md': 'Follow `hfs/rule/repo/plaintext-secret` and `hfs/rule/fe/fe-server-action-forbidden.yaml`.' });
  assert.deepEqual(docFreshFindings(context).filter((finding) => finding.code === 'HFS_DOC_RULE_UNKNOWN'), []);
});

test(`\`doc-path-missing\`@staged scope filters docs while all supplies the reference inventory`, (t) => {
  const context = fixture(t, { ...manifests, 'README.md': '`be/apps/api/src/api.env.ts`.', 'docs/unselected.md': '`be/src/missing.ts`.' }, { inScope: (file) => file === 'README.md' });
  context.all = context.files;
  context.files = ['README.md', 'docs/unselected.md'];
  assert.deepEqual(docFreshFindings(context), []);
});

test(`\`doc-path-missing\`@registered finder reaches app check with Vietnamese catalog explanations`, (t) => {
  const context = fixture(t, { ...manifests, 'README.md': `Read \`docs/missing.md\`. Follow ${UNKNOWN}. Run \`starci app missing-verb\`.` });
  assert.equal(a15Findings(context).filter((finding) => finding.code.startsWith('HFS_DOC_')).length, 3);
  const declaration = { hfs: 3, kind: 'app', project: 'demo', sides: { be: { apps: [{ name: 'api', kind: 'api' }] }, fe: { apps: [{ name: 'web', kind: 'next' }] } } };
  const result = checkRepo({ repoRoot: context.repoRoot, pins: specPins(), declaration, files: context.files, tree: false });
  const hits = result.findings.filter((finding) => finding.code.startsWith('HFS_DOC_'));
  assert.equal(hits.length, 3);
  assert.ok(hits.every((finding) => finding.titleVi && finding.whyVi && finding.nextStepVi));
});

test(`\`doc-path-missing\`@app-root judging resolves side docs once against the whole app`, (t) => {
  const files: Record<string, unknown> = { ...manifests,
    'be/jest.config.js': 'module.exports = {};',
    'be/src/tests/world/test-world.config.ts': 'export const world = {};',
    'be/docs/guides/testing.md': '[manifest](../../../package.json), [stack](../../../.starcistacks/production/infra/swarm/stack.yaml). Source `jest.config.js`, `src/tests/`, `src/tests/world/test-world.config.ts`.\nRun `npm run build`.\nMissing `be/src/retired.ts`, `src/retired` and [invalid relative](jest.config.js).',
  };
  delete files['be/package.json'];
  const context = fixture(t, files);
  const hits = appDocFindings(context);
  assert.deepEqual(hits.map((finding) => [finding.code, finding.path, finding.reference]), [
    ['HFS_DOC_PATH_MISSING', 'be/docs/guides/testing.md', 'jest.config.js'],
    ['HFS_DOC_PATH_MISSING', 'be/docs/guides/testing.md', 'be/src/retired.ts'],
    ['HFS_DOC_PATH_MISSING', 'be/docs/guides/testing.md', 'src/retired'],
  ]);
  const rootOnly = { ...context, files: ['package.json'], all: context.files };
  assert.equal(docFreshFindings(rootOnly).length, 3);
  assert.deepEqual(docFreshFindings({ ...rootOnly, inScope: (file) => file === 'README.md' }), []);
  const side = { repoRoot: path.join(context.repoRoot, 'be'), files: ['docs/guides/testing.md'], repo: { profile: 'be' } };
  assert.deepEqual(docFreshFindings({ ...side, appSide: true }), []);
  assert.ok(docFreshFindings(side).length > 0, 'a standalone side keeps its own documentation checks');
});

test('`doc-path-missing` leaves runtime documentation and other product files to their existing rules', (t) => {
  const context = fixture(t, { 'CONTEXT.md': `\`docs/missing.md\` ${UNKNOWN}`, 'notes.md': `\`docs/missing.md\` ${UNKNOWN}`, 'docs/reference.yaml': 'path: docs/missing.md' });
  assert.deepEqual(docFreshFindings(context), []);
  assert.deepEqual(docFreshFindings({ ...context, files: ['README.md'], repo: { profile: 'runtime' } }), []);
});
