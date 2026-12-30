// hfs-env-plain.spec.mts - `env-required-unset`, the plain half: a plain key a chart or its values pass to a container is read by the code of that
// container. The fixture has the shape of a real one: a service whose chart passed MESSAGE_NATS_URL while its code read NATS_URL.
// proves: ENV_PLAIN_UNREAD
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mkdtemp } from './helpers/tmpdir.mjs';
import { envParityFindings } from '../runtime/scripts/hfs/rules/env-parity.mjs';
import { ENV_PLAIN_UNREAD } from '../runtime/scripts/hfs/rules/env-plain.mjs';

const VALUES = '.starcistacks/prod/app/infra/k3s/values.yaml';
const STACKS = `environments:
  staging/app:
    deploy:
      k3s: {chart: charts/shop, values: [infra/k3s/values.yaml]}
  prod/app:
    deploy:
      k3s: {chart: charts/shop, values: [infra/k3s/values.yaml]}
      images:
        api: {app: api}
        worker: {app: worker}
        cli: {app: cli}
        web: {app: web, image: web-shop}
`;
const BASE: Record<string, string> = {
  '.starcistacks/application-stacks.yaml': STACKS,
  'be/tsconfig.json': '{ "compilerOptions": { "paths": { "@modules/*": ["./src/modules/*"] } } }',
  'be/apps/api/src/main.ts': 'import { readApiEnv } from "./api.env"\nreadApiEnv(process.env)\n',
  'be/apps/api/src/api.env.ts': 'import { parseDatabase } from "@modules/database"\nexport const readApiEnv = (env: EnvSource) => ({ port: env.optional("PORT"), db: parseDatabase(env, "core") })\n',
  'be/apps/api/Dockerfile': 'ENV PORT=3000\n# API_NOTE is history\nCMD ["sh", "-c", "exec node main.js $API_FLAGS"]\n',
  'be/apps/worker/src/main.ts': 'import { parseBus } from "@modules/bus"\nparseBus(process.env)\n',
  'be/apps/cli/src/main.ts': 'export const schema = process.env.CORE_DB_SCHEMA\n',
  'be/src/modules/bus/index.ts': 'export * from "./bus.config"\n',
  'be/src/modules/bus/bus.config.ts': '/** Once MESSAGE_NATS_URL. */\nexport const parseBus = (env: EnvSource) => ({ adapter: env.optional("MESSAGE_BUS_ADAPTER"), url: env.optional("NATS_URL") })\n',
  'be/src/modules/database/index.ts': 'export const parseDatabase = (env: EnvSource, name: string) => {\n    const prefix = `${name.toUpperCase()}_DB`\n    return { url: env.secret(`${prefix}_URL`), schema: env.string(`${prefix}_SCHEMA`) }\n}\n',
  'fe/apps/web/src/env.ts': 'export const api = process.env.NEXT_PUBLIC_API_URL\n',
  'charts/shop/values.yaml': 'services:\n  web: {image: web-shop}\n',
};

const plain = (t: TestContext, extra: Record<string, string>) => {
  const files = { ...BASE, ...extra };
  const root = mkdtemp(t, 'hfs-env-plain-');
  for (const [file, text] of Object.entries(files)) {
    const target = path.join(root, ...file.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
  return envParityFindings({ repoRoot: root, all: Object.keys(files), isRoot: true }).filter(({ code }) => code === ENV_PLAIN_UNREAD);
};
const named = (findings: ReturnType<typeof plain>) => findings.map(({ path: file, key }) => `${file} ${String(key)}`);

test('a plain key no code of its service reads is reported in the value file and in the chart, with the service named', (t) => {
  const findings = plain(t, {
    [VALUES]: 'services:\n  worker:\n    env: {MESSAGE_BUS_ADAPTER: nats, MESSAGE_NATS_URL: "nats://nats:4222"}\n',
    'charts/shop/values.yaml': 'services:\n  web: {image: web-shop}\n  worker:\n    env: {MESSAGE_NATS_URL: "nats://nats:4222"}\n',
  });
  assert.deepEqual(named(findings), ['charts/shop/values.yaml MESSAGE_NATS_URL', `${VALUES} MESSAGE_NATS_URL`]);
  assert.match(findings[1]!.message, /services\.worker\.env passes MESSAGE_NATS_URL, which no source of worker reads; give it the name the code reads, or remove it/u);
});

test('a key only another service reads is reported, and a KEYS.md that names it is no reader', (t) => {
  const findings = plain(t, {
    [VALUES]: 'services:\n  api:\n    env: {NATS_URL: "nats://nats:4222"}\n',
    '.starcistacks/prod/app/runtime/env/KEYS.md': '| `NATS_URL` | api |\n',
  });
  assert.deepEqual(named(findings), [`${VALUES} NATS_URL`]);
});

test('a key is read by its name, through a computed name, by the Dockerfile, by the runtime, or as <KEY>_FILE', (t) => {
  assert.deepEqual(named(plain(t, {
    [VALUES]: `services:
  api:
    env: {PORT: "3000", CORE_DB_SCHEMA: public, CORE_DB_URL_FILE: /run/x, API_FLAGS: "--x", NODE_ENV: production, TMPDIR: /tmp}
  worker:
    env: {MESSAGE_BUS_ADAPTER: nats, NATS_URL: "nats://nats:4222", OLD_KEY: null}
  web:
    env: {PORT: "3000", HOSTNAME: 0.0.0.0, NEXT_PUBLIC_API_URL: "https://api.example"}
cli:
  env: {CORE_DB_SCHEMA: public}
`,
  })), []);
});

test('a computed name covers what its constant allows, no more; a comment covers nothing', (t) => {
  assert.deepEqual(named(plain(t, { [VALUES]: 'services:\n  api:\n    env: {CORE_DB_URL: x, MAIL_URL: x, API_NOTE: x, NEXT_PUBLIC_API_URL: x}\n' })),
    [`${VALUES} MAIL_URL`, `${VALUES} API_NOTE`, `${VALUES} NEXT_PUBLIC_API_URL`]);
});

test('what cannot be known is not judged: an image that is no app, and an app with an import that does not resolve', (t) => {
  assert.deepEqual(named(plain(t, {
    [VALUES]: 'services:\n  db:\n    env: {POSTGRES_DB: shop}\n  web:\n    upstream: nginx:1\n    env: {NGINX_PORT: "80"}\n  worker:\n    env: {MESSAGE_NATS_URL: x}\n',
    'be/apps/worker/src/main.ts': 'import { lost } from "@modules/lost"\nlost()\n',
  })), []);
});

test('an import written inside a string is no import, and an app started as a process is part of its parent', (t) => {
  assert.deepEqual(named(plain(t, {
    [VALUES]: 'services:\n  worker:\n    env: {RUNNER_HEAP: "64", RUNNER_GONE: "1"}\n',
    'be/apps/worker/src/main.ts': 'export const stub = `\nimport { KEY } from "./key.ts"\n`\nexport const entry = join("apps", "runner", "src", "main.js")\n',
    'be/apps/runner/src/main.ts': 'export const heap = process.env.RUNNER_HEAP\n',
  })), [`${VALUES} RUNNER_GONE`]);
});

test('a key a template writes into a container of the app is judged; one of another image, of the CLI or of a script is not', (t) => {
  const job = (image: string, env: string) => `spec:\n  containers:\n    - name: job\n      image: ${image}\n      args: ["-ec", "echo $JOB_NAME"]\n      env:\n${env}`;
  assert.deepEqual(named(plain(t, {
    'charts/shop/templates/job.yaml': job('{{ include "shop.image" (list . "cli") | quote }}',
      '        - {name: QUEUE_OUTBOX_ONLY, value: "true"}\n        - name: LEFT_OVER\n          value: "1"\n        - {name: CORE_DB_SCHEMA, value: public}\n        - {name: STARCI_DB_ARMED, value: "1"}\n        - {name: TMPDIR, value: /tmp}\n        - {name: JOB_NAME, value: prune}\n        - name: SEALED\n          valueFrom: {secretKeyRef: {name: a, key: b}}\n'),
    'charts/shop/templates/db.yaml': job('{{ .Values.db.image | quote }}', '        - {name: POSTGRES_USER, value: postgres}\n'),
  })), ['charts/shop/templates/job.yaml QUEUE_OUTBOX_ONLY', 'charts/shop/templates/job.yaml LEFT_OVER']);
});

test('a service whose keys a template hands to another container is judged by every source', (t) => {
  assert.deepEqual(named(plain(t, {
    [VALUES]: 'services:\n  api:\n    env: {NATS_URL: x, GONE_URL: x}\n',
    'charts/shop/templates/seed.yaml': '{{- $api := .Values.services.api }}\n{{- range $k, $v := $api.env }}\n{{- end }}\n',
  })), [`${VALUES} GONE_URL`]);
});

test('a setting a package reads is read where its function is called, and nowhere else', (t) => {
  const env = 'services:\n  api:\n    env: {APP_ENV: prod, METRICS_PORT: "9464"}\n';
  assert.deepEqual(named(plain(t, { [VALUES]: env })), [`${VALUES} APP_ENV`, `${VALUES} METRICS_PORT`]);
  const read = 'import { parseMonitorConfig } from "@starci/monitor"\nexport const readApiEnv = (env: EnvSource) => ({ monitor: parseMonitorConfig(env, { app: "shop" }) })\n';
  assert.deepEqual(plain(t, { [VALUES]: env, 'be/apps/api/src/api.env.ts': read }), []);
  assert.deepEqual(named(plain(t, { [VALUES]: env, 'be/apps/worker/src/worker.env.ts': read })), [`${VALUES} APP_ENV`, `${VALUES} METRICS_PORT`]);
  assert.equal(plain(t, { [VALUES]: env, 'be/apps/api/src/api.env.ts': '// parseMonitorConfig(env)\nexport const readApiEnv = () => 1\n' }).length, 2);
});
