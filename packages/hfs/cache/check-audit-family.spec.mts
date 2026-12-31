// `ci-parity-step-failed`: `starci app check` runs the dependency audit of the app's managed CI. The step is read from the rendered workflow (never restated),
// CI's own expressions and NODE_OPTIONS are left to CI, and a step that fails locally is CI_PARITY_STEP_FAILED with its last lines. The database comparison is CI's: a change it judges is named.
import type { CommandRun } from './steps.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { auditStepsOf, driftNotJudged, runAuditFamily, shellArgv } from './audit-family.mjs';
import { createFakeSession } from './fake-session.mjs';
import { mkdtemp } from '../test/helpers/tmpdir.mjs';

const WORKFLOW = `name: ci
jobs:
  fast:
    steps:
      - uses: actions/checkout@v4
      - name: production dependency audit
        run: npx --no-install starci app audit --omit-dev --level=high
        env:
          NODE_OPTIONS: --max-old-space-size=6144
          AUDIT_REGISTRY: https://registry.example.invalid
          AUDIT_TOKEN: \${{ secrets.TOKEN }}
      - name: typecheck
        run: npm run typecheck
  build:
    steps:
      - name: production dependency audit
        run: echo another job
      - name: build be
        run: npm run build:be
      - name: database migration checks
        run: npx starci app db drift
`;

test('the audit step is the workflow\'s own; the builds, the typecheck and the database step are CI\'s', () => {
  assert.deepEqual(auditStepsOf(WORKFLOW), [{ run: 'npx --no-install starci app audit --omit-dev --level=high', env: { AUDIT_REGISTRY: 'https://registry.example.invalid' } }], 'the memory plan sizes the heap, and a secret CI injects is not invented');
  assert.deepEqual(auditStepsOf(WORKFLOW.replace('--level=high', '--level=${{ vars.LEVEL }}')), [], 'a step that reads an expression is CI\'s alone');
  assert.deepEqual(auditStepsOf('not: [yaml'), []);
});

test('the step runs through the shell CI uses', () => {
  assert.deepEqual(shellArgv('a && b', 'linux'), ['/bin/sh', '-c', 'a && b']);
  assert.deepEqual(shellArgv('a && b', 'win32', { ComSpec: 'C:/Windows/system32/cmd.exe' }), ['C:/Windows/system32/cmd.exe', '/d', '/s', '/c', 'a && b']);
});

test('an audit that fails is CI_PARITY_STEP_FAILED naming the job, the step and its last lines, and the same tree is audited again', async (t) => {
  const app = mkdtemp(t, 'starci-audit-');
  const calls: { kind: string; env: NodeJS.ProcessEnv }[] = [];
  let answer = { status: 1, stdout: 'AUDIT_HIGH: left-pad\nraise it', stderr: '' };
  const run: CommandRun = async ({ kind, env }) => { calls.push({ kind, env }); return answer; };
  const once = () => runAuditFamily(createFakeSession({ root: app }), { repoRoot: app, env: { PATH: 'x' }, run, steps: auditStepsOf(WORKFLOW) });
  const red = await once();
  assert.deepEqual(calls, [{ kind: 'install', env: { PATH: 'x', AUDIT_REGISTRY: 'https://registry.example.invalid' } }]);
  assert.deepEqual(red.findings.map((finding) => [finding.code, finding.level]), [['CI_PARITY_STEP_FAILED', 'error']]);
  assert.match(String(red.findings[0]?.message), /fast \/ production dependency audit .*exit 1.*AUDIT_HIGH: left-pad \| raise it/u);
  assert.deepEqual([red.report.family, red.report.checked, red.report.reused, red.report.newFindings], ['audit', 1, 0, 1]);
  answer = { status: 0, stdout: '', stderr: '' };
  assert.deepEqual((await once()).findings, []);
  assert.equal(calls.length, 2);
  assert.match((await runAuditFamily(createFakeSession({ root: app }), { repoRoot: app, env: {}, run, steps: [] })).report.reason, /has no audit step/u);
});

test('a check that compares no entity with the migrations says so when the change touches one of them, and only then', (t) => {
  const root = mkdtemp(t, 'starci-drift-');
  const entity = 'be/src/modules/billing/persistence/entities/order.entity.ts';
  const files: Record<string, string> = {
    'package.json': '{"name":"demo"}', 'be/tsconfig.json': '{"compilerOptions":{"module":"commonjs"}}',
    'be/src/modules/platform/database/entities.ts': "import { Order } from '../../billing/persistence/entities/order.entity';\nexport const ENTITIES = [Order];\n",
    [entity]: 'export class Order {}\n', 'be/src/modules/billing/billing.service.ts': 'export class BillingService {}\n',
  };
  for (const [file, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); }
  const session = createFakeSession({ files, root });
  const said = driftNotJudged(session, ['README.md', entity, 'db/migrations/20260102000000_more.sql']);
  assert.deepEqual([said?.code, said?.level, said?.path], ['CI_PARITY_DB_SKIPPED', 'warning', entity]);
  assert.match(String(said?.message), /and 1 more .*starci app db drift/u);
  assert.equal(driftNotJudged(session, ['be/src/modules/billing/billing.service.ts', 'hfs.json', 'README.md']), null, 'a service the entities do not import');
  assert.equal(driftNotJudged(createFakeSession({ files: { 'be/src/main.ts': 'export {}\n' }, root }), ['db/migrations/20260102000000_more.sql']), null, 'an app without an entity list');
});
