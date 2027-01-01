// scaffold-stack-secrets.heavy.spec.mts - every secret the rendered production stack of a fresh app names is one its release provisions. The deploy makes
// each secret itself from a sealed member and names it by its content, so a secret the stack source writes by hand is one nobody makes, and the
// first `docker stack deploy` fails with `secret not found`. The sealed members here are throwaway envelopes and the decrypt and docker doubles
// hold their values: no daemon, no real identity.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bundledPresets } from '../managed/index.mjs';
import { scaffoldApp } from '../scaffold/app.mjs';
import type { LockResult } from '../scaffold/app.mjs';
import { init } from '../runtime/scripts/api/git/init.mjs';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { checkRepo } from '../runtime/scripts/hfs/check/check.mjs';
import { declaredSealedMembers } from '../runtime/scripts/hfs/secret/sealed-members.mjs';
import { auditSecrets } from '../runtime/scripts/hfs/secret/secret-standard.mjs';
import { addKind } from '../scaffold/add.mjs';
import { loadDeployConfig } from './config.mjs';
import { provisionRelease } from './provision.mjs';
import type { ReleaseRecord } from './provision.mjs';
import { renderRelease } from './render.mjs';
import type { StackContext } from './context.mjs';

import { stackConfigModels } from '../test/helpers/stack-compose.mjs';

const HARNESS = { version: '1.1.0-alpha.3' };
const SCAFFOLDED = Date.parse('2026-10-25T00:00:00Z');
const lockedOk = (root: string): LockResult => {
  fs.writeFileSync(path.join(root, 'package-lock.json'), '{}\n');
  return { ok: true };
};

interface Service { secrets?: Array<{ source: string; target: string }>; environment?: Record<string, string> }
interface Model { services: Record<string, Service>; secrets?: Record<string, { name: string }> }

/** `add queue` on a starter whose production stack runs a worker service. */
function addedQueue(root: string): void {
  const stack = path.join(root, '.starcistacks', 'prod', 'app', 'infra', 'swarm', 'stack.yaml');
  const worker = '  worker:\n    image: "demo/worker:v0.0.0@sha256:0000000000000000000000000000000000000000000000000000000000000000"\n    networks: [app]\n';
  fs.writeFileSync(stack, fs.readFileSync(stack, 'utf8').replace(/\r?\nnetworks:\r?\n/u, `\n${worker}networks:\n`));
  const declaration = JSON.parse(fs.readFileSync(path.join(root, 'hfs.json'), 'utf8'));
  declaration.sides.be.apps.push({ name: 'worker', kind: 'worker' });
  fs.writeFileSync(path.join(root, 'hfs.json'), `${JSON.stringify(declaration, null, 2)}\n`);
  addKind({ repoRoot: root, noun: 'queue', name: 'receipt', options: { noTypes: true }, now: () => SCAFFOLDED + 60_000 });
}

/** A starter with the throwaway envelope of every sealed member its declarations name for prod/app. */
function sealedStarter(t: TestContext, grow: (root: string) => void = () => undefined) {
  const into = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-stack-secrets-'));
  t.after(() => fs.rmSync(into, { recursive: true, force: true }));
  const { root, files } = scaffoldApp({ name: 'demo', harness: HARNESS, into, presets: bundledPresets(), lock: lockedOk, initGit: init, now: () => new Date(SCAFFOLDED) });
  grow(root);
  const members = declaredSealedMembers(root).filter((member) => member.env === 'prod/app');
  const values = new Map(members.map((member) => [member.slug, Object.fromEntries(member.keys.map((key) => [key, `throwaway-${key}`]))]));
  fs.mkdirSync(path.join(root, '.starcistacks', 'prod', 'app', 'secrets'), { recursive: true });
  const envelopes = members.map((member) => {
    const file = `.starcistacks/prod/app/secrets/${member.slug}.enc.yaml`;
    fs.writeFileSync(path.join(root, file), `${member.keys.map((key) => `${key}=ENC[AES256_GCM,data:fixture,type:str]`).join('\n')}\nsops_age__list_0__map_recipient=age1fixtureaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n`);
    return file;
  });
  return { root, files: [...files, ...envelopes], members: Object.fromEntries(members.map((member) => [member.slug, member.keys])), values };
}

test('the placeholder members of a new app are the ones its deploy grants, the store login under the names its image reads', (t) => {
  const { members } = sealedStarter(t);
  assert.deepEqual(members, {
    'auth-jwt-private-key': ['AUTH_JWT_PRIVATE_KEY'],
    'core-db-url': ['CORE_DB_URL'],
    'db-password': ['POSTGRES_PASSWORD'],
    'google-client-secret': ['GOOGLE_CLIENT_SECRET'],
    'storage-access-key-id': ['STORAGE_ACCESS_KEY_ID'],
    'storage-root': ['MINIO_ROOT_PASSWORD', 'MINIO_ROOT_USER'],
    'storage-secret-access-key': ['STORAGE_SECRET_ACCESS_KEY'],
  });
});

/** Renders the starter's production release, provisions it and proves the merged stack names no secret the provision step did not make. */
async function provisionedRender({ root, values }: ReturnType<typeof sealedStarter>): Promise<Model> {
  const config = loadDeployConfig({ repoRoot: root, env: 'prod/app' });
  let override: Model | undefined;
  const created: string[] = [];
  const ctx = {
    env: { STARCI_SECRET_VERSION_KEY: 'throwaway-version-key' }, now: () => 0,
    sops: { decrypt: (file: string) => values.get(path.basename(file, '.enc.yaml')) },
    spawn: (_command: string, args: readonly string[]) => {
      if (args[0] === 'stack') {
        override = stackConfigModels(args)[1] as unknown as Model;
        return { status: 0, stdout: JSON.stringify(override), stderr: '' };
      }
      if (args[1] === 'create') created.push(args.at(-2) as string);
      return { status: 0, stdout: '', stderr: '' };
    },
  } as unknown as StackContext;
  const rendered = await renderRelease(ctx, config, { sourceSha: 'b'.repeat(40), out: path.join(root, 'render-proof'),
    images: Object.fromEntries(Object.keys(config.images).map((service) => [service, `registry.example/${service}@sha256:${'a'.repeat(64)}`])),
  });
  const release = JSON.parse(fs.readFileSync(path.join(rendered.data!.out as string, 'release.json'), 'utf8')) as ReleaseRecord;
  await provisionRelease(ctx, config, { release, execute: true });

  // what docker merges: the committed stack source, then the generated override
  const source = parseYaml(fs.readFileSync(config.stackFile, 'utf8')) as Model;
  const declared = { ...source.secrets, ...override!.secrets };
  for (const [logical, secret] of Object.entries(declared)) assert.ok(created.includes(secret.name), `nobody makes the secret ${secret.name} (${logical}) the stack names`);
  for (const service of new Set([...Object.keys(source.services), ...Object.keys(override!.services)])) {
    const mounts = [...(source.services[service]?.secrets ?? []), ...(override!.services[service]?.secrets ?? [])];
    for (const mount of mounts) assert.ok(declared[mount.source], `${service} mounts ${mount.source}, which the stack declares nowhere`);
    const environment = { ...source.services[service]?.environment, ...override!.services[service]?.environment };
    for (const [name, value] of Object.entries(environment)) {
      if (name.endsWith('_FILE')) assert.ok(mounts.some((mount) => value === `/run/secrets/${mount.target}`), `${service} reads ${name} from ${value}, which no secret mounts`);
    }
  }
  return override!;
}

test('every secret the rendered production stack names is one the release provisions, under the file its variable points at', async (t) => {
  const override = await provisionedRender(sealedStarter(t));
  for (const [service, name] of [['db', 'POSTGRES_PASSWORD_FILE'], ['storage', 'MINIO_ROOT_USER_FILE'], ['storage', 'MINIO_ROOT_PASSWORD_FILE'], ['storage-init', 'MINIO_ROOT_USER_FILE']] as const) {
    assert.ok(override.services[service]!.environment![name], `${service} is given ${name}`);
  }
});

test('the sealed members of a new app raise no stack or environment finding and no undeclared key', (t) => {
  const { root, files } = sealedStarter(t);
  const codes = checkRepo({ repoRoot: root, harness: HARNESS, files }).findings.map((finding) => finding.code).filter((code) => /^(?:STACKS_|ENV_)/u.test(code));
  assert.deepEqual(codes, []);
  assert.deepEqual(auditSecrets(root, 'prod/app').filter((finding) => finding.code === 'UNDECLARED_KEY'), []);
});

test('the Redis `add queue` declares is granted its password like every other secret, and the release provisions it', async (t) => {
  const starter = sealedStarter(t, addedQueue);
  assert.deepEqual(starter.members['redis-password'], ['QUEUE_REDIS_PASSWORD']);
  const override = await provisionedRender(starter);
  for (const service of ['redis', 'worker']) assert.equal(override.services[service]!.environment!['QUEUE_REDIS_PASSWORD_FILE'], '/run/secrets/QUEUE_REDIS_PASSWORD', service);
  const stack = fs.readFileSync(path.join(starter.root, '.starcistacks', 'prod', 'app', 'infra', 'swarm', 'stack.yaml'), 'utf8');
  for (const read of stack.matchAll(/\/run\/secrets\/([A-Za-z0-9_-]+)/gu)) assert.equal(read[1] === '<KEY>' || read[1] === 'QUEUE_REDIS_PASSWORD', true, `the stack source reads ${read[0]}`);
  assert.deepEqual(auditSecrets(starter.root, 'prod/app').filter((finding) => finding.code === 'UNDECLARED_KEY'), []);
});
