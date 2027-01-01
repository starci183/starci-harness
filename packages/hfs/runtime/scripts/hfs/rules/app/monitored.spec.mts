// proves: HFS_MONITOR_MISSING
/** `app-unmonitored`: every program of an app is watched, or the app says why not and who measures it. */
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { monitoredFindings } from './monitored.mjs';

const STACKS = '.starcistacks/application-stacks.yaml';
const REGISTER = 'import { MonitorModule } from "@starci/monitor"\nexport const platformModules = () => [MonitorModule.register({ isGlobal: true })]\n';
const MAIN = 'export {}\n';

function judge(t: TestContext, files: Record<string, string>): [string, string][] {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-proof-app-unmonitored-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return monitoredFindings({ repoRoot: root, all: Object.keys(files) }).map((finding) => {
    assert.equal(finding.code, 'HFS_MONITOR_MISSING');
    assert.equal(finding.level, 'warning');
    return [String(finding.path), String(finding.message)];
  });
}

const API = { 'be/apps/api/src/main.ts': MAIN, 'be/apps/api/src/compose/platform.ts': REGISTER };

test('a program that registers the module passes, in its own folder or through the shared composition', (t) => {
  assert.deepEqual(judge(t, API), []);
  assert.deepEqual(judge(t, {
    'be/apps/api/src/main.ts': MAIN,
    'be/apps/api/src/app.module.ts': 'import { platformModules } from "@modules/platform/composition"\nexport { platformModules }\n',
    'be/src/modules/platform/composition/platform-modules.ts': REGISTER,
  }), []);
});

test('a program that does not is told, also where only a spec or an unused composition registers it', (t) => {
  const findings = judge(t, { 'be/apps/worker/src/main.ts': MAIN, 'be/apps/worker/src/main.spec.ts': REGISTER, 'be/src/modules/platform/composition/platform-modules.ts': REGISTER });
  assert.deepEqual(findings.map(([file]) => file), ['be/apps/worker/src/main.ts']);
  assert.match(findings[0]?.[1] ?? '', /nothing watches this program/u);
});

test('the word of the app stands for a program of a personal machine, and for one another program measures', (t) => {
  const stated = 'unmonitored:\n  tool: {why: personal-machine}\n  sandbox: {why: foreign-code, measuredBy: api}\n';
  assert.deepEqual(judge(t, { ...API, 'be/apps/tool/src/main.ts': MAIN, 'be/apps/sandbox/src/main.ts': MAIN, [STACKS]: stated }), []);
});

test('a word that is not so is told: nobody named, a measurer not watched, itself, a program that is gone or is watched', (t) => {
  const programs = { ...API, 'be/apps/sandbox/src/main.ts': MAIN, 'be/apps/tool/src/main.ts': MAIN };
  const said = (text: string): string[] => judge(t, { ...programs, [STACKS]: `unmonitored:\n  tool: {why: personal-machine}\n${text}` }).map(([file, message]) => { assert.equal(file, STACKS); return message; });
  const one = (text: string, expected: RegExp): void => { const told = said(text); assert.equal(told.length, 1); assert.match(told[0] ?? '', expected); };
  one('  sandbox: {why: foreign-code}\n', /name it in `measuredBy`/u);
  one('  sandbox: {why: child-process, measuredBy: tool}\n', /tool is no other program/u);
  one('  sandbox: {why: child-process, measuredBy: sandbox}\n', /sandbox is no other program/u);
  one('  sandbox: {why: child-process, measuredBy: api}\n  gone: {why: personal-machine}\n', /there is no be\/apps\/gone/u);
  one('  sandbox: {why: child-process, measuredBy: api}\n  api: {why: personal-machine}\n', /registers MonitorModule: take it out/u);
});

test('a Next app starts the monitor of its server and of its pages', (t) => {
  const page = { 'fe/apps/web/src/app/page.tsx': MAIN };
  assert.deepEqual(judge(t, page).map(([file]) => file), ['fe/apps/web/src/instrumentation.ts', 'fe/apps/web/src/instrumentation-client.ts']);
  const server = 'import { startNextMonitor } from "@starci/monitor/next"\nexport const register = () => startNextMonitor()\n';
  const pages = 'import { startBrowserMonitor } from "@starci/monitor/browser"\nstartBrowserMonitor()\n';
  assert.deepEqual(judge(t, { ...page, 'fe/apps/web/src/instrumentation.ts': server, 'fe/apps/web/src/instrumentation-client.ts': pages }), []);
  assert.deepEqual(judge(t, { ...page, 'fe/apps/web/src/instrumentation.ts': server, 'fe/apps/web/src/instrumentation-client.ts': 'export {}\n' }).map(([file]) => file), ['fe/apps/web/src/instrumentation-client.ts']);
});

const COMPONENTS = 'components:\n  api: {image: "shop/api:v1"}\n  db: {image: "registry.example/postgresql:17@sha256:0"}\n  redis: {image: "redis:7"}\n';
const WHOLE = '{logs: true, metrics: [{service: api, port: 9464}], traces: true, exporters: [{kind: postgres}, {kind: redis}], alerts: {telegram: {member: alerts, owner: "@somebody"}}}';
const swarm = (monitoring: string, more = ''): string => `${COMPONENTS}environments:\n  prod/app:\n    runtime: docker-swarm\n    components: {api: {}, db: {}, redis: {}}\n    secrets: [{member: errors, key: GLITCHTIP_DSN}]\n${monitoring === '' ? '' : `    monitoring: ${monitoring}\n`}${more}`;

test('a prod unit on Docker Swarm fills every part of the monitoring centre', (t) => {
  assert.deepEqual(judge(t, { ...API, [STACKS]: swarm(WHOLE) }), []);
  assert.deepEqual(judge(t, { ...API, [STACKS]: swarm(WHOLE.replace('logs: true', 'logs: false, logPush: [api]')) }), []);
  const told = (text: string): string => { const findings = judge(t, { ...API, [STACKS]: text }); assert.equal(findings.length, 1); return findings[0]?.[1] ?? ''; };
  const none = told(swarm('').replace('GLITCHTIP_DSN', 'OTHER'));
  for (const part of ['Prometheus', 'Loki', 'Tempo', 'GlitchTip', 'postgres, redis', 'from outside', 'Alertmanager']) assert.ok(none.includes(part), part);
  const only = (from: string, to: string, part: RegExp): void => { const message = told(swarm(WHOLE.replace(from, to))); assert.match(message, part); assert.ok(!message.includes(';'), message); };
  only('logs: true', 'logs: false', /Loki/u);
  only('traces: true', 'traces: []', /Tempo/u);
  only('{kind: redis}', '{kind: ingress}', /`exporters` of redis$/u);
  only('logs: true', 'logs: true, probes: false', /from outside/u);
  only('alerts: {telegram: {member: alerts, owner: "@somebody"}}', 'alerts: {}', /Alertmanager/u);
});

test('a prod unit on Kubernetes turns on the collector of its chart; another environment and a deferred unit owe nothing', (t) => {
  const cluster = 'environments:\n  prod/app: {runtime: k3s, deploy: {k3s: {values: [infra/k3s/values.yaml]}}}\n  prod/later: {runtime: docker-swarm, status: deferred}\n  staging/app: {runtime: docker-swarm}\n';
  const VALUES = '.starcistacks/prod/app/infra/k3s/values.yaml';
  assert.deepEqual(judge(t, { [STACKS]: cluster, [VALUES]: 'monitoring: {enabled: true}\n' }), []);
  for (const values of ['monitoring: {enabled: false}\n', 'replicas: 1\n']) {
    const findings = judge(t, { [STACKS]: cluster, [VALUES]: values });
    assert.equal(findings.length, 1);
    assert.match(findings[0]?.[1] ?? '', /environments\.prod\/app/u);
  }
});
