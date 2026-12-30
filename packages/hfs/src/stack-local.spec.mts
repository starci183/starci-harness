// The dev verbs of `starci app stack` (contexts/project/dev-stack/dev-verbs.yaml) against a fake docker, fake probes and a sealed-looking custody:
// the manifest block is judged, the doctor's prerequisite table names the owner step per OS, `up` runs its steps in order and is idempotent,
// `down` never removes a volume, and a machine without the identity or the values is refused without minting anything.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeLocal } from '../runtime/scripts/hfs/stack-local-config.mjs';
import { stackMain } from '../stack/cli.mjs';
import type { RunResult, Sops, Spawn } from '../stack/context.mjs';
import type { LocalDeps } from '../stack/local-run.mjs';
import { redact } from '../stack/local-run.mjs';
import { seedDevCustody } from '../runtime/scripts/hfs/secret-dev-init.mjs';

const BLOCK = `
      ports: {db: 54322, api: 3001}
      services: [{name: db, wait: healthy}]
      database:
        service: db
        port: db
        urlEnv: CORE_DB_URL
        password: {member: db, key: OWNER_PASSWORD}
        adminPassword: {member: db, key: ADMIN_PASSWORD}
        appPassword: {member: db, key: APP_PASSWORD}
      composeEnv: [{name: POSTGRES_PASSWORD, member: db, key: ADMIN_PASSWORD}]
      custody:
        - {member: db, key: ADMIN_PASSWORD, kind: password}
        - {member: db, key: OWNER_PASSWORD, kind: password}
        - {member: db, key: APP_PASSWORD, kind: password}
        - {member: auth, key: JWT_KEY, kind: ec-pem, publicKey: JWT_PUBLIC}
      setup: [{name: install, argv: [npm, ci], heavy: install, skipIfExists: node_modules}]
      seed: [{name: owner, argv: [node, seed.mjs], files: [JWT_KEY]}]
      processes:
        - {name: api, argv: [node, api.mjs], port: api, files: [JWT_KEY], env: {PORT: "\${port.api}"}}
      ready: [{name: api-live, url: "http://localhost:\${port.api}/health/live"}]
      verify: [{name: api-live, url: "http://localhost:\${port.api}/health/live"}]
      origins: [{name: api, url: "http://localhost:\${port.api}"}]`;

const MEMBER = (keys: string[]): string => `${keys.map((key) => `${key}: ENC[AES256_GCM,data:eA==,iv:aXY=,tag:dGc=,type:str]`).join('\n')}\nsops:\n  mac: ENC[AES256_GCM,data:eA==,iv:aXY=,tag:dGc=,type:str]\n  age:\n    - recipient: age1fake\n`;

/** An app with a dev environment; `sealed` members exist unless the case wants a bare folder. */
function app(t: { after: (fn: () => void) => void }, { sealed = true, runtime = 'docker-compose', block = BLOCK, extraKeys = [] }: { sealed?: boolean; runtime?: string; block?: string; extraKeys?: string[] } = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-stack-local-'));
  // the host's state and local folders sit beside the app (host() below): they go with it
  t.after(() => { for (const folder of [root, `${root}-local`, `${root}-state`]) fs.rmSync(folder, { recursive: true, force: true }); });
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({ project: 'demo', databases: { core: { schema: 'public', apps: ['api'] } } }));
  fs.writeFileSync(path.join(root, '.nvmrc'), '22\n');
  fs.mkdirSync(path.join(root, '.starcistacks', 'dev', 'app', 'infra', 'compose'), { recursive: true });
  fs.mkdirSync(path.join(root, '.starcistacks', 'dev', 'app', 'secrets'), { recursive: true });
  fs.writeFileSync(path.join(root, '.starcistacks', 'dev', 'app', 'infra', 'compose', 'compose.yaml'), 'services:\n  db:\n    image: postgres\n');
  fs.writeFileSync(path.join(root, '.starcistacks', 'application-stacks.yaml'), `schema: starci/application-stacks\nstacks:\n  app: {summary: the app}\nenvironments:\n  dev/app:\n    status: supported\n    runtime: ${runtime}\n    composeFiles: [infra/compose/compose.yaml]\n    components: {}\n    runbook: README.md\n    secrets: []\n    local:${block}\n`);
  if (sealed) {
    fs.writeFileSync(path.join(root, '.starcistacks', 'dev', 'app', 'secrets', 'db.enc.yaml'), MEMBER(['ADMIN_PASSWORD', 'OWNER_PASSWORD', 'APP_PASSWORD', ...extraKeys]));
    fs.writeFileSync(path.join(root, '.starcistacks', 'dev', 'app', 'secrets', 'auth.enc.yaml'), MEMBER(['JWT_KEY', 'JWT_PUBLIC']));
  }
  return root;
}

interface Call { command: string; args: readonly string[]; input?: unknown; env?: NodeJS.ProcessEnv | undefined; background?: boolean }

/** A host with every tool; `missing` names commands that are not installed, `held` ports someone else listens on. */
/** When the fake stack's volume was created; a test moves it to stand for a wiped stack with new volumes. */
const volumeCreatedAt = { at: '2026-01-01 00:00:00 +0000 UTC' };

/** `startMs` starts the fake clock later (a record that is old by now); `sleep` always advances it, so every wait on it ends. */
function host(root: string, { platform = 'linux', missing = [], decrypt, startMs = 0 }: { platform?: NodeJS.Platform; missing?: string[]; decrypt?: Sops['decrypt']; startMs?: number } = {}) {
  const calls: Call[] = [];
  const out: string[] = [];
  const err: string[] = [];
  const answer = (command: string, args: readonly string[]): RunResult => {
    const ok = (stdout = ''): RunResult => ({ status: 0, stdout, stderr: '' });
    if (missing.includes(command)) return { status: null, stdout: '', stderr: '', error: Object.assign(new Error('not found'), { code: 'ENOENT' }) };
    if (command === 'node') return ok('v22.15.0\n');
    if (command === 'cmd.exe' || command === 'npm') return ok('11.0.0\n');
    if (command === 'git') return ok('git version 2.50.0\n');
    if (command === 'wsl.exe') return ok();
    if (command === 'docker' && args[0] === '--version') return ok('Docker version 29.0.0\n');
    if (command === 'docker' && args[0] === 'info') return ok('29.0.0 linux\n');
    if (command === 'docker' && args[0] === 'compose' && args[1] === 'version') return ok('2.30.0\n');
    if (command === 'docker' && args[0] === 'compose' && args.includes('ps')) return ok('cid1\n');
    if (command === 'docker' && args[0] === 'inspect') return ok('running healthy\n');
    if (command === 'docker' && args[0] === 'ps') return ok('');
    if (command === 'docker' && args[0] === 'volume' && args[1] === 'ls') return ok('stack_db\n');
    if (command === 'docker' && args[0] === 'volume' && args[1] === 'inspect') return ok(`stack_db ${volumeCreatedAt.at}\n`);
    return ok();
  };
  const spawn = ((command: string, args: readonly string[], options: { input?: unknown; env?: NodeJS.ProcessEnv; background?: boolean } = {}) => {
    calls.push({ command, args, input: options.input, env: options.env, background: options.background === true });
    if (options.background) return { pid: 4242, unref() {} };
    return answer(command, args);
  }) as unknown as Spawn;
  const sops: Sops = { decrypt: decrypt ?? ((file: string) => Object.fromEntries([...fs.readFileSync(file, 'utf8').matchAll(/^([A-Z_]+): ENC/gmu)].map((match) => [match[1] as string, `value-of-${match[1]}-0123456789`])) ), updateKeys: () => {} };
  let clock = startMs;
  const io = {
    cwd: root, platform, spawn, sops,
    env: { LOCALAPPDATA: path.join(root, '..', `${path.basename(root)}-local`), XDG_DATA_HOME: path.join(root, '..', `${path.basename(root)}-local`), HOME: root, USERPROFILE: root, STARCI_LOCAL_ROOT: path.join(root, '..', `${path.basename(root)}-state`) } as NodeJS.ProcessEnv,
    stdout: (text: string) => { out.push(text); }, stderr: (text: string) => { err.push(text); },
    sleep: async () => { clock += 1000; }, now: () => clock,
    fetch: (async () => ({ status: 200, text: async () => 'ok' })) as unknown as typeof fetch,
  };
  return { io, calls, out, err };
}

// `kill` is always injected: the fake spawn's pids (4242) are not this spec's processes, so no case may reach a real `process.kill` or `taskkill`.
const deps = (extra: LocalDeps = {}): LocalDeps => ({ kill: () => undefined, portFree: async () => true, diskFreeGb: () => 100, memoryMb: () => ({ total: 16000 }), alive: () => false, tcpOpen: async () => true, migrate: async () => 0, adopt: async () => 0, ...extra });
const run = (_root: string, argv: string[], h: ReturnType<typeof host>, extra: LocalDeps = {}): Promise<number> => stackMain(argv, { ...h.io, localDeps: deps(extra) });

test('the local block is judged: closed fields, one port each, an own role, the app role with its password', () => {
  const good = normalizeLocal({ ports: { db: 54322 }, services: [{ name: 'db', wait: 'healthy' }] }, { project: 'demo', env: 'dev' });
  assert.equal(good.problems.length, 0);
  assert.equal(good.config?.project, 'demo-dev');
  const bad = normalizeLocal({
    ports: { db: 54322, api: 54322 }, services: [{ name: 'db', wait: 'tcp' }], extra: 1,
    database: { service: 'db', port: 'db', urlEnv: 'URL', role: 'postgres', password: { member: 'db', key: 'A' }, adminPassword: { member: 'db', key: 'B' } },
    ready: [{ name: 'x', url: 'https://example.com/' }],
  }, { project: 'demo', env: 'dev' });
  const text = bad.problems.map((item) => `${item.at}: ${item.message}`).join('\n');
  assert.match(text, /extra: is not a field/u);
  assert.match(text, /ports\.api: is the port of db too/u);
  assert.match(text, /services\[0\]\.port: must name a declared port when wait is tcp/u);
  assert.match(text, /database\.role: must be a role of this environment alone/u);
  assert.match(text, /ready\[0\]\.url: must be an http URL on the loopback/u);
});

test('doctor prints the owner-run install step per OS for each missing prerequisite and changes nothing', async (t) => {
  const root = app(t);
  for (const [platform, step] of [['win32', 'winget install Docker.DockerDesktop'], ['darwin', 'brew install --cask docker'], ['linux', 'sudo apt install docker.io']] as const) {
    const h = host(root, { platform, missing: ['docker', 'sops', 'age'] });
    assert.equal(await run(root, ['doctor', '--env', 'dev/app'], h), 1, platform);
    const text = h.out.join('');
    assert.match(text, /FAIL {2}docker: docker not found on PATH/u);
    assert.ok(text.includes(`owner step: ${step}`), `${platform}: ${text}`);
    assert.match(text, /FAIL {2}sops: sops not found on PATH/u, 'sealed members make sops and age prerequisites');
    assert.equal(platform === 'win32', /wsl: WSL2 is installed/u.test(text));
    assert.ok(h.calls.every((call) => !(call.command === 'docker' && ['up', 'down', 'build', 'pull'].includes(String(call.args[3])))), 'read-only');
    assert.doesNotMatch(text, /value-of-/u);
  }
});

test('doctor refuses an old Node, a held port (naming the holder), low disk and memory', async (t) => {
  const root = app(t);
  fs.writeFileSync(path.join(root, '.nvmrc'), '24\n');
  const h = host(root);
  const code = await run(root, ['doctor', '--env', 'dev/app'], h, { portFree: async (port) => port !== 3001, diskFreeGb: () => 2, memoryMb: () => ({ total: 1000 }) });
  assert.equal(code, 1);
  const text = h.out.join('');
  assert.match(text, /FAIL {2}node: node 22\.15\.0 found, 24 or newer wanted/u);
  assert.match(text, /FAIL {2}port api: 3001 is held by an unknown process/u);
  assert.match(text, /FAIL {2}disk: 2 GB free, 10 GB wanted/u);
  assert.match(text, /FAIL {2}memory: 1000 MB RAM, 4096 MB wanted/u);
});

test('doctor reports the base port: the role table of the native ports and an overlapping range of another app on the machine (`stacks-base-port-undeclared`)', async (t) => {
  const root = app(t);
  const manifest = path.join(root, '.starcistacks', 'application-stacks.yaml');
  fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace('    local:\n', '    local:\n      basePort: 3000\n').replace('db: 54322', 'db: 3090'));
  const clear = host(root);
  assert.equal(await run(root, ['doctor', '--env', 'dev/app'], clear, { peers: () => [{ project: 'neighbour', repoRoot: 'D:/apps/neighbour', basePort: 3100 }] }), 0);
  assert.match(clear.out.join(''), /ok {4}base port: 3000 \(3000\.\.3099\)/u);
  assert.match(clear.out.join(''), /ok {4}port range: 3000\.\.3099 overlaps no other project; compared neighbour 3100\.\.3199 \(D:\/apps\/neighbour\)/u);
  const clash = host(root);
  assert.equal(await run(root, ['doctor', '--env', 'dev/app'], clash, { peers: () => [{ project: 'neighbour', repoRoot: 'D:/apps/neighbour', basePort: 3050 }] }), 1);
  assert.match(clash.out.join(''), /FAIL {2}port range: 3000\.\.3099 overlaps neighbour 3050\.\.3149 \(D:\/apps\/neighbour\)/u);
  fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace('basePort: 3000', 'basePort: 3010'));
  const off = host(root);
  assert.equal(await run(root, ['doctor', '--env', 'dev/app'], off, { peers: () => [] }), 1);
  assert.match(off.out.join(''), /FAIL {2}base port: processes\.api is the api: basePort \+ 1 = 3011, not 3001/u);
});

test('up is a dry run without --execute and refuses a machine that fails the table before any effect', async (t) => {
  const root = app(t);
  const dry = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app'], dry), 0);
  assert.match(dry.out.join(''), /dry run: nothing was started/u);
  assert.equal(dry.calls.filter((call) => call.command === 'docker' && call.args.includes('up')).length, 0);
  const bare = host(root, { missing: ['docker'] });
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], bare), 2);
  assert.match(bare.err.join(''), /STACK_LOCAL_HOST/u);
  assert.equal(bare.calls.filter((call) => call.args.includes('up') || call.args.includes('ci')).length, 0);
});

test('up --execute runs the steps in order, hands custody over as files, and a second run starts nothing twice', async (t) => {
  const root = app(t);
  const h = host(root);
  const record: string[] = [];
  const first = await run(root, ['up', '--env', 'dev/app', '--execute'], h, { migrate: async (name, env) => { record.push(`migrate ${name} ${String(env.DATABASE_URL).startsWith('postgresql://core_migrator:')}`); return 0; } });
  assert.equal(first, 0, h.err.join(''));
  const steps = h.calls.map((call) => `${call.command} ${call.args.filter((arg) => !arg.includes(path.sep)).join(' ')}`);
  const index = (needle: string): number => steps.findIndex((step) => step.includes(needle));
  assert.ok(index('npm') >= 0 && index('npm') < index('up -d --no-build db'), 'setup before the services');
  assert.ok(steps.some((step) => /compose.* up -d --no-build db$/u.test(step) || step.includes('up -d --no-build db')), 'startup never builds an undeclared image');
  assert.ok(index('up -d --no-build db') > 0 && index('exec -T db') > index('up -d --no-build db'), 'the database role is provisioned after the service is up');
  assert.deepEqual(record, ['migrate DATABASE_URL true']);
  const sql = h.calls.filter((call) => call.args.includes('exec')).map((call) => String(call.input));
  assert.match(sql[0] as string, /CREATE DATABASE "demo_dev_app"/u);
  // The bootstrap of the four roles of the declared database: no login is a superuser, the owner cannot log in, public loses CREATE.
  assert.match(sql[1] as string, /CREATE ROLE "core_owner" NOLOGIN/u);
  assert.match(sql[1] as string, /CREATE ROLE "core_migrator" LOGIN/u);
  assert.match(sql[1] as string, /ALTER ROLE "core_app" PASSWORD '[^']+'/u);
  assert.match(sql[1] as string, /REVOKE CREATE ON SCHEMA public FROM PUBLIC/u);
  assert.doesNotMatch(sql[1] as string, /(?<!NO)SUPERUSER/u);
  assert.ok(h.calls.every((call) => !call.args.some((arg) => arg.includes('value-of-'))), 'no value is ever an argument');
  const started = h.calls.find((call) => call.background);
  assert.ok(started && /_FILE$/mu.test(Object.keys(started.env ?? {}).filter((key) => key.endsWith('_FILE')).join('\n')), 'the process reads custody through <KEY>_FILE');
  assert.equal((started?.env as NodeJS.ProcessEnv).PORT, '3001');
  assert.match(h.out.join(''), /origin api: http:\/\/localhost:3001/u);
  assert.match(h.out.join(''), /seed owner: done/u);
  const again = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], again, { alive: () => true }), 0, again.err.join(''));
  assert.equal(again.calls.filter((call) => call.background).length, 0, 'a running process is kept');
  assert.match(again.out.join(''), /seed owner: already done/u);
  volumeCreatedAt.at = '2026-02-02 00:00:00 +0000 UTC';
  const wiped = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], wiped, { alive: () => true }), 0, wiped.err.join(''));
  assert.match(wiped.out.join(''), /seed owner: done/u, 'new volumes run the seed commands again: a state file that outlived the data is no receipt');
  volumeCreatedAt.at = '2026-01-01 00:00:00 +0000 UTC';
});

test('a recorded pid that another process now holds is discarded, not trusted: up starts fresh, down never kills it', async (t) => {
  const root = app(t);
  const first = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], first), 0, first.err.join(''));
  const started = first.calls.find((call) => call.background);
  assert.ok(started);
  const recordedCommand = [started.command, ...started.args].join(' ');
  // the pid is alive again after a reboot, but it is another program
  const reused = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], reused, { alive: () => true, commandLine: () => 'C:/Windows/System32/svchost.exe -k netsvcs' }), 0, reused.err.join(''));
  assert.match(reused.out.join(''), /process api: discarded a stale record: pid [0-9]+ is alive but runs another command/u);
  assert.equal(reused.calls.filter((call) => call.background).length, 1, 'the api is started fresh');
  // the pid alive with the recorded command line is ours and kept
  const ours = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], ours, { alive: () => true, commandLine: () => recordedCommand }), 0, ours.err.join(''));
  assert.equal(ours.calls.filter((call) => call.background).length, 0, 'the same command on a listening port is kept');
  // the right command but nothing listening long after it started: the environment's own tree whose server died, stopped and started fresh
  const quiet = host(root, { startMs: 3_600_000 });
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], quiet, { alive: () => true, commandLine: () => recordedCommand, tcpOpen: async () => false }), 0, quiet.err.join(''));
  assert.match(quiet.out.join(''), /process api: stopped its previous tree \(pid [0-9]+\): pid [0-9]+ still runs the recorded command but nothing listens on its port/u);
  assert.equal(quiet.calls.filter((call) => call.background).length, 1, 'the api is started fresh');
  // down leaves a stranger alone
  const killed: number[] = [];
  const down = host(root);
  assert.equal(await run(root, ['down', '--env', 'dev/app', '--execute'], down, { alive: () => true, commandLine: () => 'notepad.exe', kill: (pid) => killed.push(pid) }), 0, down.err.join(''));
  assert.deepEqual(killed, [], 'a process that is not ours is never ended');
  assert.match(down.out.join(''), /left running: pid [0-9]+ is alive but runs another command/u);
});

test('up applies the seed levels after the migrations, in the database container under the owner role, with the receipts table', async (t) => {
  const root = app(t);
  for (const [file, text] of [
    ['.starcistacks/seeds/seeds.yaml', 'schema: starci/seeds\nentries:\n  - {id: plans, kind: sql, path: sql/010-plans.sql, target: primary, mode: upsert}\n  - {id: modules, kind: data, path: data/modules.json, target: [node, cli.js, modules, seed], schema: module.schema.json, mode: upsert}\n'],
    ['.starcistacks/seeds/sql/010-plans.sql', "insert into plans values ('free') on conflict do nothing;\n"],
    ['.starcistacks/seeds/data/modules.json', '{"id": "sales"}\n'],
    ['module.schema.json', '{"type": "object", "required": ["id"]}\n'],
  ] as const) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  const h = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], h), 0, h.err.join(''));
  assert.match(h.out.join(''), /seed shared\/plans: applied \(sql, upsert, 1 file\)/u);
  const steps = h.calls.map((call) => call.args.join(' '));
  const copied = steps.findIndex((step) => step.startsWith('cp ') && step.includes('010-plans.sql cid1:'));
  assert.ok(copied > 0 && steps.slice(0, copied).some((step) => step.includes('create table if not exists public.starci_seed_receipts')), 'the receipts table first, then the seed file in the database container');
  assert.ok(steps.some((step) => step.includes('postgresql://core_migrator')), 'the migrator of the database, never a superuser');
  const loaded = h.calls.find((call) => call.command === 'node' && call.args.includes('modules'));
  assert.deepEqual(JSON.parse(String(loaded?.input)).documents, [{ path: 'data/modules.json', document: { id: 'sales' } }]);
  assert.equal(loaded?.env?.PORT, '3001', 'the app command gets the api process environment, its ports expanded');
  assert.ok(loaded?.env?.JWT_KEY_FILE, 'and its custody files as *_FILE pointers');
  assert.ok(Object.keys(loaded?.env ?? {}).some((key) => key.startsWith('CORE_DB_URL')), 'and the database URL the api reads');
  assert.equal(JSON.stringify(h.out).includes('value-of-JWT_KEY'), false, 'no opened value reaches the output');
  const dry = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app'], dry), 0);
  assert.match(dry.out.join(''), /plan seed levels: \.starcistacks\/seeds, then \.starcistacks\/dev\/app\/seeds/u);
});

test('a missing value is refused with the owner step, and a machine without the identity with the way to obtain it, never a replacement', async (t) => {
  const bare = app(t, { sealed: false });
  const a = host(bare);
  assert.equal(await run(bare, ['up', '--env', 'dev/app', '--execute'], a), 2);
  assert.match(a.err.join(''), /STACK_LOCAL_CUSTODY_MISSING: .*starci app secret init --env dev\/app --execute/u);
  const sealed = app(t);
  const b = host(sealed, { decrypt: () => { throw new Error('no identity: this machine holds none of age1fake'); } });
  assert.equal(await run(sealed, ['up', '--env', 'dev/app', '--execute'], b), 2);
  assert.match(b.err.join(''), /STACK_LOCAL_IDENTITY_MISSING: .*obtained from the owner.*a replacement is never generated/u);
  assert.equal(b.calls.filter((call) => call.args.includes('up')).length, 0);
});

test('down ends the processes and stops the project but never removes a volume', async (t) => {
  const root = app(t);
  const h = host(root);
  await run(root, ['up', '--env', 'dev/app', '--execute'], h);
  const killed: number[] = [];
  const stop = host(root);
  assert.equal(await run(root, ['down', '--env', 'dev/app', '--execute'], stop, { alive: () => true, kill: (pid) => killed.push(pid) }), 0, stop.err.join(''));
  assert.deepEqual(killed, [4242]);
  const down = stop.calls.find((call) => call.args.includes('down'));
  assert.ok(down);
  assert.ok(!down.args.includes('-v') && !down.args.includes('--volumes') && !down.args.includes('--rmi'));
  assert.ok(down.args.includes('demo-dev-app'), 'only its own compose project');
});

test('status and verify read desired against running, logs are bounded and redacted', async (t) => {
  const root = app(t);
  const h = host(root);
  await run(root, ['up', '--env', 'dev/app', '--execute'], h);
  const up = host(root);
  assert.equal(await run(root, ['status', '--env', 'dev/app'], up, { alive: () => true }), 0, up.out.join(''));
  assert.match(up.out.join(''), /migrations: receipt \w+ is (current|stale)/u);
  const gone = host(root);
  assert.equal(await run(root, ['verify', '--env', 'dev/app'], gone, { alive: () => false }), 1);
  assert.match(gone.out.join(''), /api not running/u);
  const verified = host(root);
  assert.equal(await run(root, ['verify', '--env', 'dev/app'], verified, { alive: () => true }), 0);
  const noService = host(root);
  assert.equal(await run(root, ['logs', '--env', 'dev/app'], noService), 2);
  assert.match(noService.err.join(''), /STACK_LOCAL_LOGS_SERVICE/u);
  assert.equal(redact('DB_PASSWORD=hunter2 token: abc Authorization: Bearer xyz ok=1'), 'DB_PASSWORD=[redacted] token: [redacted] Authorization: Bearer [redacted] ok=1');
});

test('a swarm environment keeps the swarm verbs and refuses the dev-only ones', async (t) => {
  const root = app(t, { runtime: 'docker-swarm' });
  const h = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], h), 2);
  assert.match(h.err.join(''), /STACK_LOCAL_NOT_DEV/u);
});

test('secret init --env creates dev values once, never for a swarm environment, never over a sealed value', (t) => {
  const root = app(t, { sealed: false });
  const sealedWrites: Array<{ file: string; keys: string[] }> = [];
  const sops = { seal: ({ plaintext, filenameOverride }: { plaintext: string; filenameOverride: string }) => { sealedWrites.push({ file: path.basename(filenameOverride), keys: [...plaintext.matchAll(/^([A-Z_]+):/gmu)].map((m) => m[1] as string) }); return MEMBER([...plaintext.matchAll(/^([A-Z_]+):/gmu)].map((m) => m[1] as string)); }, decrypt: () => ({}) } as never;
  const out: string[] = [];
  assert.equal(seedDevCustody(root, 'dev/app', { execute: false, sops: () => sops, stdout: (text) => out.push(text) }), 0);
  assert.equal(sealedWrites.length, 0, 'a dry run writes nothing');
  assert.equal(seedDevCustody(root, 'dev/app', { execute: true, sops: () => sops, stdout: (text) => out.push(text) }), 0);
  assert.deepEqual(sealedWrites.map((item) => item.file).sort(), ['auth.enc.yaml', 'db.enc.yaml']);
  assert.deepEqual(sealedWrites.find((item) => item.file === 'auth.enc.yaml')?.keys, ['JWT_KEY', 'JWT_PUBLIC']);
  const second: string[] = [];
  const before = sealedWrites.length;
  seedDevCustody(root, 'dev/app', { execute: true, sops: () => sops, stdout: (text) => second.push(text) });
  assert.equal(sealedWrites.length, before, 'a sealed value is kept');
  assert.match(second.join(''), /kept dev\/app\/db ADMIN_PASSWORD \(already sealed, never replaced\)/u);
  const swarm = app(t, { runtime: 'docker-swarm' });
  assert.throws(() => seedDevCustody(swarm, 'dev/app', { execute: true, sops: () => sops, stdout: () => {} }), /only a docker-compose dev environment gets generated values/u);
});

const WITH_CONNECTION = `${BLOCK.replace('port: api, files: [JWT_KEY]', 'port: api, files: [JWT_KEY, LEDGER_DB_URL]')}
      databases:
        - {connection: ledger, urlEnv: LEDGER_DB_URL, password: {member: db, key: LEDGER_PASSWORD}}`;

test('the databases list is judged: it needs the database block, own role and URL key, and defaults the role to the environment role and the connection', () => {
  const ports = { db: 54322 };
  const services = [{ name: 'db', wait: 'healthy' }];
  const base = { service: 'db', port: 'db', urlEnv: 'URL', password: { member: 'db', key: 'A' }, adminPassword: { member: 'db', key: 'B' } };
  const good = normalizeLocal({ ports, services, database: base, databases: [{ connection: 'ledger-books', urlEnv: 'LEDGER_URL', password: { member: 'db', key: 'C' } }] }, { project: 'demo', env: 'dev/app' });
  assert.deepEqual(good.problems, []);
  assert.deepEqual(good.config?.databases.map((database) => [database.connection, database.role, database.name, database.service, database.adminPassword.key]), [['ledger-books', 'demo_dev_app_ledger_books', 'demo_dev_app_ledger_books', 'db', 'B']]);
  const alone = normalizeLocal({ ports, services, databases: [{ connection: 'ledger', urlEnv: 'LEDGER_URL', password: { member: 'db', key: 'C' } }] }, { project: 'demo', env: 'dev' });
  assert.match(alone.problems.map((item) => `${item.at}: ${item.message}`).join('\n'), /databases: needs the `database` block/u);
  const bad = normalizeLocal({
    ports, services, database: base,
    databases: [
      { connection: 'ledger', urlEnv: 'URL', password: { member: 'db', key: 'C' } },
      { connection: 'ledger', urlEnv: 'LEDGER_URL', role: 'postgres', password: { member: 'db', key: 'C' } },
      { connection: 'audit', urlEnv: 'AUDIT_URL', password: { member: 'db', key: 'C' }, extra: 1 },
    ],
  }, { project: 'demo', env: 'dev' });
  const text = bad.problems.map((item) => `${item.at}: ${item.message}`).join('\n');
  assert.match(text, /databases\[0\]\.urlEnv: must differ from the URL key of the `database` block/u);
  assert.match(text, /databases\[1\]\.role: must be a role of this connection alone/u);
  assert.match(text, /databases\[1\]: repeats a connection, role, database or URL key/u);
  assert.match(text, /extra: is not a field/u);
});

test('up provisions the role and database of each further connection and hands only its owner process the URL file', async (t) => {
  const root = app(t, { block: WITH_CONNECTION, extraKeys: ['LEDGER_PASSWORD'] });
  const h = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], h), 0, h.err.join(''));
  const sql = h.calls.filter((call) => call.args.includes('exec')).map((call) => String(call.input));
  assert.match(sql[0] as string, /CREATE DATABASE "demo_dev_app"/u);
  assert.match(sql[1] as string, /CREATE ROLE "core_migrator" LOGIN/u);
  // The environment's earlier login (a superuser that owned everything) is retired; a further connection keeps its own login role and database.
  assert.match(sql[2] as string, /REASSIGN OWNED BY "demo_dev_app" TO "core_owner"; ALTER ROLE "demo_dev_app" NOSUPERUSER NOLOGIN/u);
  assert.match(sql[3] as string, /CREATE ROLE "demo_dev_app_ledger" LOGIN SUPERUSER PASSWORD/u);
  assert.match(sql[3] as string, /CREATE DATABASE "demo_dev_app_ledger" OWNER "demo_dev_app_ledger"/u);
  assert.match(h.out.join(''), /database: demo_dev_app ready on port 54322 with core_owner, core_migrator, core_app, core_readonly; database: role demo_dev_app_ledger and database demo_dev_app_ledger ready.*\(connection ledger\)/u);
  const api = h.calls.find((call) => call.background);
  const file = (api?.env as NodeJS.ProcessEnv).LEDGER_DB_URL_FILE;
  assert.ok(file, 'the owner process reads the connection URL through <KEY>_FILE');
  assert.match(fs.readFileSync(file as string, 'utf8'), /^postgresql:\/\/demo_dev_app_ledger:[^@]+@127\.0\.0\.1:54322\/demo_dev_app_ledger$/u);
  const seed = h.calls.find((call) => !call.background && call.env && 'JWT_KEY_FILE' in call.env);
  assert.equal(seed?.env && 'LEDGER_DB_URL_FILE' in seed.env, false, 'a run that does not list the key never gets the connection URL');
});

test('a process that lists DATABASE_OWNER_URL in files gets the owner connection as a file, and no other run does', async (t) => {
  const root = app(t, { block: BLOCK.replace('port: api, files: [JWT_KEY]', 'port: api, files: [JWT_KEY, DATABASE_OWNER_URL]') });
  const h = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], h), 0, h.err.join(''));
  const api = h.calls.find((call) => call.background);
  const file = (api?.env as NodeJS.ProcessEnv).DATABASE_OWNER_URL_FILE;
  assert.ok(file, 'the listing process reads the owner connection through DATABASE_OWNER_URL_FILE');
  assert.match(fs.readFileSync(file as string, 'utf8'), /^postgresql:\/\/postgres:[^@]+@127\.0\.0\.1:\d+\/demo_dev_app$/u, 'the admin connection (the superuser: backup and restore), never one of the four roles');
  const seed = h.calls.find((call) => !call.background && call.env && 'JWT_KEY_FILE' in call.env);
  assert.equal(seed?.env && 'DATABASE_OWNER_URL_FILE' in seed.env, false, 'a run that does not list the key never gets the owner connection');
});

test('an always seed command runs on every up (a TypeORM migration runner); a once command keeps its volume receipt', async (t) => {
  const root = app(t, { block: BLOCK.replace('seed: [{name: owner, argv: [node, seed.mjs], files: [JWT_KEY]}]', 'seed: [{name: owner, argv: [node, seed.mjs], files: [JWT_KEY]}, {name: migrate-typeorm, argv: [node, typeorm.mjs], mode: always}]') });
  const first = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], first), 0, first.err.join(''));
  assert.match(first.out.join(''), /seed migrate-typeorm: done \(always\)/u);
  const again = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], again, { alive: () => true }), 0, again.err.join(''));
  assert.match(again.out.join(''), /seed owner: already done/u);
  assert.match(again.out.join(''), /seed migrate-typeorm: done \(always\)/u, 'a new migration reaches an existing stack');
  assert.ok(again.calls.some((call) => call.args.includes('typeorm.mjs')), 'the runner ran again');
});

test('the seed mode is judged: once or always', () => {
  const bad = normalizeLocal({ ports: { db: 54322 }, services: [{ name: 'db', wait: 'healthy' }], seed: [{ name: 'x', argv: ['node', 'x.mjs'], mode: 'sometimes' }] }, { project: 'demo', env: 'dev' });
  assert.ok(bad.problems.some((problem) => JSON.stringify(problem).includes('must be once or always')), JSON.stringify(bad.problems));
  const good = normalizeLocal({ ports: { db: 54322 }, services: [{ name: 'db', wait: 'healthy' }], seed: [{ name: 'x', argv: ['node', 'x.mjs'], mode: 'always' }] }, { project: 'demo', env: 'dev' });
  assert.equal(good.config?.seed[0]?.mode, 'always', JSON.stringify(good.problems));
});

test('a failed db migrate names its coded refusal instead of a bare exit', async (t) => {
  const root = app(t);
  const h = host(root);
  const code = await run(root, ['up', '--env', 'dev/app', '--execute'], h, { migrate: async () => 2 });
  assert.notEqual(code, 0);
  assert.match(h.err.join('') + h.out.join(''), /STACK_LOCAL_MIGRATE/u);
});

test('the always seed commands run right after db migrate, before the seed levels (and the loader of the pinned standards), the once commands after them', async (t) => {
  const root = app(t, { block: BLOCK.replace('seed: [{name: owner, argv: [node, seed.mjs], files: [JWT_KEY]}]', 'seed: [{name: owner, argv: [node, seed.mjs], files: [JWT_KEY]}, {name: migrate-typeorm, argv: [node, typeorm.mjs], mode: always}]') });
  fs.mkdirSync(path.join(root, '.starcistacks', 'seeds', 'sql'), { recursive: true });
  fs.writeFileSync(path.join(root, '.starcistacks/seeds/seeds.yaml'), 'schema: starci/seeds\nentries:\n  - {id: plans, kind: sql, path: sql/010-plans.sql, target: primary, mode: upsert}\n');
  fs.writeFileSync(path.join(root, '.starcistacks/seeds/sql/010-plans.sql'), "insert into plans values ('free') on conflict do nothing;\n");
  const h = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], h), 0, h.err.join(''));
  const steps = h.calls.map((call) => call.args.join(' '));
  const runner = steps.findIndex((step) => step.includes('typeorm.mjs'));
  const level = steps.findIndex((step) => step.includes('create table if not exists public.starci_seed_receipts'));
  const once = steps.findIndex((step) => step.includes('seed.mjs'));
  assert.ok(runner >= 0 && level > runner && once > level, `runner ${String(runner)} < seed levels ${String(level)} < once ${String(once)}`);
});

test('up with a declared baseline starts the database service alone, adopts it, then starts the rest and migrates; a refused adopt stops before migrate; --only starts one service', async (t) => {
  const withBaseline = (): string => {
    const root = app(t);
    const file = path.join(root, '.starcistacks', 'application-stacks.yaml');
    fs.writeFileSync(file, `${fs.readFileSync(file, 'utf8').replace(/\s*$/u, '\n')}database:\n  databases:\n    core: {baseline: baseline}\n`);
    return root;
  };
  const root = withBaseline();
  const h = host(root);
  const record: string[] = [];
  const code = await run(root, ['up', '--env', 'dev/app', '--execute'], h, {
    adopt: async (name, env, _cwd, report) => { record.push(`adopt ${name} ${String(env.DATABASE_URL).startsWith('postgresql://core_migrator:')}`); report.push('adopted: the history holds 20260101000000.'); return 0; },
    migrate: async () => { record.push('migrate'); return 0; },
  });
  assert.equal(code, 0, h.err.join(''));
  assert.deepEqual(record, ['adopt DATABASE_URL true', 'migrate'], 'adopt runs before migrate');
  const steps = h.calls.map((call) => call.args.join(' '));
  assert.ok(steps.findIndex((step) => step.includes('up -d --no-build db')) < steps.findIndex((step) => step.includes('exec -T db')), 'the database service is up before it is provisioned');
  assert.match(h.out.join(''), /adopt: core adopted: the history holds/u);
  const refused = host(root);
  const migrated: string[] = [];
  const stopped = await run(root, ['up', '--env', 'dev/app', '--execute'], refused, {
    adopt: async (_name, _env, _cwd, report) => { report.push('starci app db adopt: DB_ADOPT_SCHEMA_DIFFERS: the database schema is not the baseline', '  + TABLE public users: in the baseline, not in the database'); return 2; },
    migrate: async () => { migrated.push('migrate'); return 0; },
  });
  assert.notEqual(stopped, 0);
  assert.match(refused.err.join('') + refused.out.join(''), /STACK_LOCAL_ADOPT[\s\S]*DB_ADOPT_SCHEMA_DIFFERS[\s\S]*TABLE public users/u, 'the refusal carries the diff');
  assert.deepEqual(migrated, [], 'migrate did not run');
  const only = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute', '--only', 'db'], only, { migrate: async () => { throw new Error('no migrate under --only'); }, adopt: async () => { throw new Error('no adopt under --only'); } }), 0, only.err.join(''));
  assert.match(only.out.join(''), /only db: started; nothing else ran/u);
  assert.equal(only.calls.filter((call) => call.background).length, 0, 'no process starts under --only');
});

test('up adopts every database hfs.json declares, by name and before migrate, with or without a baseline; a refusal names the database and its own command', async (t) => {
  const root = app(t);
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({ project: 'demo', databases: { core: { schema: 'public', apps: ['api'] }, licensing: { schema: 'licensing', apps: ['api'] }, launch: { schema: 'launch', apps: ['api'] } } }));
  const h = host(root);
  const record: string[] = [];
  const code = await run(root, ['up', '--env', 'dev/app', '--execute'], h, {
    adopt: async (_urlEnv, _env, _cwd, report, name) => {
      record.push(`adopt ${String(name)}`);
      report.push(name === 'launch' ? 'the schema launch holds no tables: nothing to adopt (starci app db migrate --database launch builds it).' : `adopted: starci_migrations."${String(name)}" holds 2 version(s).`);
      return 0;
    },
    migrate: async () => { record.push('migrate'); return 0; },
  });
  assert.equal(code, 0, h.err.join(''));
  assert.deepEqual(record, ['adopt core', 'adopt licensing', 'adopt launch', 'migrate', 'migrate', 'migrate'], 'each declared database is adopted in order, then each is migrated as its own migrator');
  assert.match(h.out.join(''), /adopt: core adopted: starci_migrations."core" holds 2 version\(s\)\.; licensing adopted: [^;]+; launch the schema launch holds no tables: nothing to adopt/u);
  const refused = host(root);
  const after: string[] = [];
  const stopped = await run(root, ['up', '--env', 'dev/app', '--execute'], refused, {
    adopt: async (_urlEnv, _env, _cwd, report, name) => {
      after.push(String(name));
      if (name !== 'licensing') return 0;
      report.push('starci app db adopt: DB_ADOPT_NO_BASELINE: the schema licensing of database licensing holds 3 table(s)');
      return 2;
    },
    migrate: async () => { after.push('migrate'); return 0; },
  });
  assert.notEqual(stopped, 0);
  assert.match(refused.err.join('') + refused.out.join(''), /STACK_LOCAL_ADOPT: database licensing could not be adopted[\s\S]*DB_ADOPT_NO_BASELINE[\s\S]*starci app db adopt --database licensing --env dev/u, 'the refusal names the database and the command that prints its report');
  assert.deepEqual(after, ['core', 'licensing'], 'a refused database stops the run: launch and migrate do not run');
});

test('a unit holding some databases sets up, adopts and migrates only those, and each process gets its own database as its own app role', async (t) => {
  // nivoos dev/control: plain postgres (no pgvector) holds licensing and launch, never core; license, launch-api and control-worker each bind one.
  const block = BLOCK
    .replace('urlEnv: CORE_DB_URL', 'urlEnv: LICENSING_DB_URL\n        holds: [licensing, launch]')
    .replace(/ {6}processes:\n.*\n/u, [
      '      processes:',
      '        - {name: license, argv: [node, license.mjs], port: api, files: [JWT_KEY], env: {PORT: "${port.api}"}, database: {name: licensing, urlEnv: LICENSING_DB_URL}}',
      '        - {name: launch-api, argv: [node, launch.mjs], database: {name: launch, urlEnv: LAUNCH_DB_URL}}',
      '        - {name: control-worker, argv: [node, worker.mjs], database: {name: launch, urlEnv: LAUNCH_DB_URL}}',
      '',
    ].join('\n'));
  const root = app(t, { block });
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({ project: 'demo', databases: { core: { schema: 'public', apps: ['api'], extensions: ['unaccent', 'vector'] }, licensing: { schema: 'licensing', apps: ['license'] }, launch: { schema: 'launch', apps: ['license'] } } }));
  const h = host(root);
  const record: string[] = [];
  const files = new Map<string, string>();
  const spawnOf = h.io.spawn;
  h.io.spawn = ((command: string, args: readonly string[], options: { env?: NodeJS.ProcessEnv; background?: boolean } = {}) => {
    // read each URL file the moment a process starts: the file is the process's alone
    if (options.background) for (const [key, value] of Object.entries(options.env ?? {})) if (/_DB_URL_FILE$/u.test(key) && value) files.set(`${String(args.find((arg) => arg.endsWith('.mjs')) ?? command)} ${key}`, fs.readFileSync(value, 'utf8'));
    return (spawnOf as unknown as (...rest: unknown[]) => unknown)(command, args, options);
  }) as unknown as Spawn;
  const code = await run(root, ['up', '--env', 'dev/app', '--execute'], h, {
    adopt: async (_urlEnv, _env, _cwd, _report, name) => { record.push(`adopt ${String(name)}`); return 0; },
    migrate: async (_urlEnv, env, _cwd, name) => { record.push(`migrate ${String(name)} ${String(env.DATABASE_URL).split(':')[1]?.slice(2)}`); return 0; },
  });
  assert.equal(code, 0, h.err.join(''));
  assert.deepEqual(record, ['adopt licensing', 'adopt launch', 'migrate licensing licensing_migrator', 'migrate launch launch_migrator'], 'only the held databases, each as its own migrator');
  const sql = h.calls.filter((call) => call.args.includes('exec')).map((call) => String(call.input)).join('\n');
  assert.match(sql, /CREATE ROLE "licensing_owner" NOLOGIN/u);
  assert.match(sql, /CREATE ROLE "launch_owner" NOLOGIN/u);
  assert.doesNotMatch(sql, /core_owner|core_app/u, 'no role of a database the unit does not hold');
  assert.doesNotMatch(sql, /vector|unaccent/u, 'no extension of a database the unit does not hold: plain postgres has no pgvector');
  const urls = [...files].map(([where, url]) => `${where} ${url.replace(/:[^:@]+@/u, ':***@')}`);
  assert.deepEqual(urls.sort(), [
    'launch.mjs LAUNCH_DB_URL_FILE postgresql://launch_app:***@127.0.0.1:54322/demo_dev_app',
    'license.mjs LICENSING_DB_URL_FILE postgresql://licensing_app:***@127.0.0.1:54322/demo_dev_app',
    'worker.mjs LAUNCH_DB_URL_FILE postgresql://launch_app:***@127.0.0.1:54322/demo_dev_app',
  ], 'each process gets the URL of its own database alone, as that database app role');
  assert.doesNotMatch(h.out.join(''), /value-of-/u);
  const plan = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app'], plan), 0, plan.err.join(''));
  assert.match(plan.out.join(''), /plan database: demo_dev_app holding licensing, launch, with the four roles of each/u);
});

test('a service declared after: migrate starts once the database is migrated and the always runners ran, before the seed levels, so an empty database comes up in one run', async (t) => {
  const block = BLOCK
    .replace('services: [{name: db, wait: healthy}]', 'services: [{name: db, wait: healthy}, {name: cdc, wait: healthy, after: migrate}, {name: mail, wait: healthy}]')
    .replace('seed: [{name: owner, argv: [node, seed.mjs], files: [JWT_KEY]}]', 'seed: [{name: owner, argv: [node, seed.mjs], files: [JWT_KEY]}, {name: migrate-typeorm, argv: [node, typeorm.mjs], mode: always}]');
  const root = app(t, { block });
  fs.mkdirSync(path.join(root, '.starcistacks', 'seeds', 'sql'), { recursive: true });
  fs.writeFileSync(path.join(root, '.starcistacks/seeds/seeds.yaml'), 'schema: starci/seeds\nentries:\n  - {id: plans, kind: sql, path: sql/010-plans.sql, target: primary, mode: upsert}\n');
  fs.writeFileSync(path.join(root, '.starcistacks/seeds/sql/010-plans.sql'), "insert into plans values ('free') on conflict do nothing;\n");
  const dry = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app'], dry), 0, dry.err.join(''));
  const plan = dry.out.join('');
  assert.match(plan, /plan services: compose up -d --no-build db \(wait healthy\), mail \(wait healthy\) /u, 'the early services leave the after-migrate one out');
  assert.ok(plan.indexOf('then starci app db migrate') < plan.indexOf('plan service after migrate: compose up -d --no-build cdc'), 'the plan names it after the migrate');
  const h = host(root);
  let migrated = -1;
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], h, { migrate: async () => { migrated = h.calls.length; return 0; } }), 0, h.err.join(''));
  const steps = h.calls.map((call) => call.args.join(' '));
  const mail = steps.findIndex((step) => step.endsWith('up -d --no-build mail'));
  const runner = steps.findIndex((step) => step.includes('typeorm.mjs'));
  const cdc = steps.findIndex((step) => step.endsWith('up -d --no-build cdc'));
  const level = steps.findIndex((step) => step.includes('create table if not exists public.starci_seed_receipts'));
  assert.ok(mail >= 0 && mail < migrated, `the other services start before the migrate (mail ${String(mail)}, migrate ${String(migrated)})`);
  assert.ok(runner >= migrated && cdc > runner && level > cdc, `migrate ${String(migrated)} < always runner ${String(runner)} < cdc ${String(cdc)} < seed levels ${String(level)}`);
  assert.ok(steps.some((step) => step.includes('inspect') && step.includes('cdc')) || /service cdc/u.test(h.out.join('')), 'its health is waited for');
  // An already migrated database runs the same order: the migrate is a no-op and the service starts after it.
  const again = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], again), 0, again.err.join(''));
  assert.ok(again.calls.some((call) => call.args.join(' ').endsWith('up -d --no-build cdc')));
});

test('after is judged: migrate only, and never on the database service', () => {
  const judged = (services: unknown[]): string => normalizeLocal({ ports: { db: 54322 }, services, database: { service: 'db', port: 'db', urlEnv: 'CORE_DB_URL', password: { member: 'db', key: 'OWNER_PASSWORD' }, adminPassword: { member: 'db', key: 'ADMIN_PASSWORD' } } }, { project: 'demo', env: 'dev' }).problems.map((item) => `${item.at}: ${item.message}`).join('\n');
  assert.match(judged([{ name: 'db', wait: 'healthy' }, { name: 'cdc', wait: 'healthy', after: 'ready' }]), /services\[1\]\.after: must be migrate/u);
  assert.match(judged([{ name: 'db', wait: 'healthy', after: 'migrate' }]), /database\.service: must start before the migrations/u);
  assert.doesNotMatch(judged([{ name: 'db', wait: 'healthy' }, { name: 'cdc', wait: 'healthy', after: 'migrate' }]), /after|database\.service/u);
});

const SERVED = BLOCK.replace(
  '        - {name: api, argv: [node, api.mjs], port: api, files: [JWT_KEY], env: {PORT: "${port.api}"}}',
  '        - {name: api, argv: [node, --watch, api.mjs], port: api, files: [JWT_KEY], env: {PORT: "${port.api}"}, health: {url: "http://localhost:${port.api}/health/live"}, serve: {build: {argv: [npm, run, build:be], cwd: .}, argv: [node, dist/api.js], cwd: be}}',
);

test('the built mode of a process is judged: serve needs its argv, its build an argv, every path inside the app', () => {
  const judged = (serve: unknown) => normalizeLocal({ ports: { api: 3001, db: 54322 }, services: [{ name: 'db', wait: 'healthy' }], processes: [{ name: 'api', argv: ['node', 'api.mjs'], port: 'api', serve }] }, { project: 'demo', env: 'dev' });
  const good = judged({ build: { argv: ['npm', 'run', 'build'] }, argv: ['node', 'dist/main.js'], cwd: 'be' });
  assert.equal(good.problems.length, 0, JSON.stringify(good.problems));
  assert.deepEqual(good.config?.processes[0]?.serve, { argv: ['node', 'dist/main.js'], cwd: 'be', build: { argv: ['npm', 'run', 'build'], cwd: null } });
  assert.equal(normalizeLocal({ ports: { api: 3001, db: 54322 }, services: [{ name: 'db', wait: 'healthy' }], processes: [{ name: 'api', argv: ['node', 'api.mjs'] }] }, { project: 'demo', env: 'dev' }).config?.processes[0]?.serve, null, 'no serve block: the process runs its own argv');
  const text = (problems: Array<{ at: string; message: string }>): string => problems.map((item) => `${item.at}: ${item.message}`).join('\n');
  assert.match(text(judged({ argv: ['node', 'x.js'], watch: true }).problems), /processes\[0\]\.serve\.watch/u);
  assert.match(text(judged({ argv: [] }).problems), /processes\[0\]\.serve\.argv: must hold the command that serves the built artifact/u);
  assert.match(text(judged({ argv: ['node', 'x.js'], build: { argv: [] } }).problems), /processes\[0\]\.serve\.build\.argv: must hold the build command/u);
  assert.match(text(judged({ argv: ['node', 'x.js'], cwd: '../x' }).problems), /processes\[0\]\.serve\.cwd: must be a relative path inside the app root/u);
  assert.match(text(judged({ argv: ['node', '${port.nope}'] }).problems), /serve of api: names the undeclared port nope/u);
});

test('up builds and serves the built artifact by default; the watcher runs only with --watch', async (t) => {
  const root = app(t, { block: SERVED });
  const served = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app'], served), 0, served.err.join(''));
  assert.match(served.out.join(''), /plan build api: npm run build:be/u);
  assert.match(served.out.join(''), /plan process api \(serve\): node dist\/api\.js/u);
  const up = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], up), 0, up.err.join(''));
  const build = up.calls.findIndex((call) => call.args.includes('build:be'));
  const start = up.calls.findIndex((call) => call.background);
  assert.ok(build >= 0 && build < start, 'the build runs before the built api starts');
  assert.deepEqual(up.calls[start]?.args.slice(-1), ['dist/api.js']);
  assert.equal(up.calls[build]?.env?.JWT_KEY_FILE, undefined, 'the build gets no custody file');
  assert.match(up.out.join(''), /process api: built \(slot a\), started \(pid 4242, built artifact\)/u);
  assert.equal(up.calls[build]?.env?.STARCI_SERVE_SLOT, 'a', 'the build names its slot');
  assert.equal(up.calls[start]?.env?.STARCI_SERVE_SLOT, 'a', 'and so does the start, which reads the same output');
  const watchRoot = app(t, { block: SERVED });
  const watched = host(watchRoot);
  assert.equal(await run(watchRoot, ['up', '--env', 'dev/app', '--execute', '--watch'], watched), 0, watched.err.join(''));
  assert.equal(watched.calls.some((call) => call.args.includes('build:be')), false, '--watch builds nothing');
  assert.ok(watched.calls.find((call) => call.background)?.args.includes('--watch'));
});

test('restart rebuilds and restarts only the named processes, waits for their health, and leaves compose, volumes and the tunnel alone', async (t) => {
  const root = app(t, { block: SERVED });
  const first = host(root);
  assert.equal(await run(root, ['restart', '--env', 'dev/app', '--process', 'api', '--execute'], first), 2, 'a stack that is not up is refused');
  assert.match(first.err.join(''), /STACK_LOCAL_NOT_UP/u);
  const up = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], up), 0, up.err.join(''));
  const started = up.calls.find((call) => call.background);
  const recorded = started ? [started.command, ...started.args].join(' ') : '';
  const dry = host(root);
  assert.equal(await run(root, ['restart', '--env', 'dev/app', '--process', 'api'], dry), 0, dry.err.join(''));
  assert.match(dry.out.join(''), /plan build api[\s\S]*plan stop api \(pid 4242\)[\s\S]*plan wait api: http:\/\/localhost:\$\{port\.api\}\/health\/live[\s\S]*dry run/u);
  assert.equal(dry.calls.some((call) => call.background), false);
  const unknown = host(root);
  assert.equal(await run(root, ['restart', '--env', 'dev/app', '--process', 'worker', '--execute'], unknown), 2);
  assert.match(unknown.err.join(''), /--process names no process of dev\/app: worker \(declared: api\)/u);
  const killed: Array<{ pid: number; calls: number }> = [];
  const again = host(root);
  assert.equal(await run(root, ['restart', '--env', 'dev/app', '--process', 'api', '--execute'], again, { alive: () => true, commandLine: () => recorded, kill: (pid) => killed.push({ pid, calls: again.calls.length }) }), 0, again.err.join(''));
  assert.deepEqual(killed.map((kill) => kill.pid), [4242], 'the running api is ended');
  const rebuilt = again.calls.findIndex((call) => call.args.includes('build:be'));
  assert.ok(rebuilt >= 0, 'the api is rebuilt');
  assert.ok(rebuilt < (killed[0]?.calls ?? 0), 'the build runs while the running api keeps serving, before it is ended');
  assert.equal(again.calls[rebuilt]?.env?.STARCI_SERVE_SLOT, 'b', 'into the slot the running api does not use');
  assert.match(again.out.join(''), /process api: built \(slot b\) while pid 4242 kept serving/u);
  assert.equal(again.calls.filter((call) => call.background).length, 1, 'and started once');
  assert.equal(again.calls.some((call) => call.command === 'docker' && call.args.includes('compose') && (call.args.includes('up') || call.args.includes('down') || call.args.includes('restart'))), false, 'no compose service is touched');
  assert.match(again.out.join(''), /ok {4}ready api: http:\/\/localhost:3001\/health\/live answered 200/u);
  assert.match(again.out.join(''), /kept up: the compose services, their volumes, the custody files and the dev tunnel/u);
  const sick = host(root);
  sick.io.fetch = (async () => ({ status: 503, text: async () => '' })) as unknown as typeof fetch;
  assert.equal(await run(root, ['restart', '--env', 'dev/app', '--process', 'api', '--execute', '--timeout', '2'], sick, { alive: () => false }), 1);
  assert.match(sick.out.join(''), /FAIL {2}ready api[\s\S]*api is not healthy 2 s after its start; read its log with: starci app stack logs --env dev\/app --service api/u);
});

test('a restart counts the readiness wait of a process from its start: a build queued for a heavy-command slot past the budget is no failed restart', async (t) => {
  const root = app(t, { block: SERVED });
  const up = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], up), 0, up.err.join(''));
  const started = up.calls.find((call) => call.background);
  const recorded = started ? [started.command, ...started.args].join(' ') : '';
  const queued = host(root);
  // the governed build waits 10 s in the heavy queue (longer than the 3 s budget) before it runs; the fake clock moves by the same sleep as every wait
  queued.io = { ...queued.io, heavy: async () => { for (let second = 0; second < 10; second += 1) await queued.io.sleep(); return { status: 0, stdout: '', stderr: '' }; } } as typeof queued.io;
  // the started api answers 503 while it warms up, then 200
  let probes = 0;
  queued.io.fetch = (async () => { probes += 1; return { status: probes <= 2 ? 503 : 200, text: async () => '' }; }) as unknown as typeof fetch;
  assert.equal(await run(root, ['restart', '--env', 'dev/app', '--process', 'api', '--execute', '--timeout', '3'], queued, { alive: () => true, commandLine: () => recorded, kill: () => undefined }), 0, queued.out.join('') + queued.err.join(''));
  assert.match(queued.out.join(''), /ok {4}ready api: http:\/\/localhost:3001\/health\/live answered 200/u);
  assert.doesNotMatch(queued.out.join(''), /FAIL|is not healthy/u);
  assert.equal(probes, 3, 'the probe ran from the start of the process, through its warm-up');
});

test('a restarted process is waited for over each tunnel hostname that routes its port, on its health path', async () => {
  const { restartProbes } = await import('../stack/local-restart.mjs');
  const health = { name: 'api', url: 'http://localhost:${port.api}/health/live', method: 'GET', status: 200, contains: null };
  const process = { name: 'api', argv: ['node'], cwd: 'be', heavy: 'none' as const, skipIfExists: null, env: {}, files: [], after: 'migrate' as const, port: 'api', health, serve: null, database: null };
  const local = { tunnel: { name: 't', routes: [{ name: 'api', host: 'api.dev.example.com', port: 'api' }, { name: 'web', host: 'dev.example.com', port: 'web' }] } } as unknown as Parameters<typeof restartProbes>[0];
  assert.deepEqual(restartProbes(local, process).map((row) => row.url), ['http://localhost:${port.api}/health/live', 'https://api.dev.example.com/health/live']);
  assert.deepEqual(restartProbes(local, { ...process, health: null }), []);
});

test('a restart whose tunnel hostname does not answer (a route with no DNS record yet) stays green and says WARN; a failed loopback probe still fails it', async (t) => {
  const root = app(t, { block: SERVED });
  const up = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], up), 0, up.err.join(''));
  const stacks = path.join(root, '.starcistacks', 'application-stacks.yaml');
  fs.writeFileSync(stacks, fs.readFileSync(stacks, 'utf8').replace(SERVED, SERVED.replace('      ready:', '      tunnel: {name: t, routes: [{name: api, host: api.dev.example.com, port: api}]}\n      ready:')));
  const started = up.calls.find((call) => call.background);
  const recorded = started ? [started.command, ...started.args].join(' ') : '';
  const routeless = host(root);
  routeless.io.fetch = (async (url: string) => ({ status: String(url).startsWith('https://') ? 404 : 200, text: async () => '' })) as unknown as typeof fetch;
  assert.equal(await run(root, ['restart', '--env', 'dev/app', '--process', 'api', '--execute', '--timeout', '2'], routeless, { alive: () => true, commandLine: () => recorded, kill: () => undefined }), 0, routeless.err.join(''));
  assert.match(routeless.out.join(''), /ok {4}ready api: http:\/\/localhost:3001\/health\/live answered 200/u);
  assert.match(routeless.out.join(''), /WARN {2}ready api-tunnel: https:\/\/api\.dev\.example\.com\/health\/live answered 404, 200 expected/u);
  assert.doesNotMatch(routeless.out.join(''), /is not healthy/u);
  const sick = host(root);
  sick.io.fetch = (async () => ({ status: 503, text: async () => '' })) as unknown as typeof fetch;
  assert.equal(await run(root, ['restart', '--env', 'dev/app', '--process', 'api', '--execute', '--timeout', '2'], sick, { alive: () => true, commandLine: () => recorded, kill: () => undefined }), 1);
  assert.match(sick.out.join(''), /FAIL {2}ready api: [\s\S]*api is not healthy/u);
});

const EDGED = BLOCK.replace('ports: {db: 54322, api: 3001}', 'ports: {db: 54322, api: 3001, web: 3000}').replace(
  '        - {name: api, argv: [node, api.mjs], port: api, files: [JWT_KEY], env: {PORT: "${port.api}"}}',
  '        - {name: api, argv: [node, api.mjs], port: api, files: [JWT_KEY], env: {PORT: "${port.api}"}}\n        - {name: web, argv: [npx, next, dev, --port, "${port.web}"], cwd: fe/apps/web, port: web, health: {url: "http://localhost:${port.web}/"}}',
);
const TUNNELED = EDGED.replace('      ready:', '      tunnel: {name: t, routes: [{name: web, host: app.dev.example.com, port: web}]}\n      ready:');

test('the owner never gets a half-built web: a web the tunnel publishes restarts behind its edge on a backend port, and the edge outlives the restart', async (t) => {
  const root = app(t, { block: EDGED });
  const up = host(root);
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], up), 0, up.err.join(''));
  const stacks = path.join(root, '.starcistacks', 'application-stacks.yaml');
  fs.writeFileSync(stacks, fs.readFileSync(stacks, 'utf8').replace(EDGED, TUNNELED));
  const configs: Array<{ listen: number; probePath: string; marker: string | null }> = [];
  const edgeDeps = { freePort: async () => 4567, processTable: () => [], startEdge: async (config: { listen: number; probePath: string; marker: string | null }) => { configs.push(config); return { pid: 777, command: 'node edge-server.mjs' }; } };
  const restart = host(root);
  assert.equal(await run(root, ['restart', '--env', 'dev/app', '--process', 'web', '--execute'], restart, { ...edgeDeps, alive: () => false }), 0, restart.err.join(''));
  const web = restart.calls.find((call) => call.background);
  assert.ok(web?.args.includes('4567') && !web.args.includes('3000'), 'the web listens on the backend port, the declared one is the edge one');
  assert.deepEqual(configs.map((config) => [config.listen, config.probePath, config.marker]), [[3000, '/', null]], 'the edge holds the declared port and probes the health path (no Grammar in this app, so no CSS rule is asked for)');
  assert.match(restart.out.join(''), /edge web: listening on port 3000 \(pid 777\)/u);
  assert.match(restart.out.join(''), /process web: started \(pid 4242, watch, behind its edge on backend port 4567\)/u);
  assert.match(restart.out.join(''), /ok {4}ready web-tunnel: https:\/\/app\.dev\.example\.com\/ answered 200/u);
  const again = host(root);
  assert.equal(await run(root, ['restart', '--env', 'dev/app', '--process', 'web', '--execute'], again, { ...edgeDeps, freePort: async () => 4568, alive: () => true, kill: () => undefined, commandLine: (pid) => (pid === 777 ? 'node edge-server.mjs' : 'npx next dev --port 4567') }), 0, again.err.join(''));
  assert.equal(configs.length, 1, 'a running edge of the same script is kept: the restart only points it at the new backend');
  assert.match(again.out.join(''), /behind its edge on backend port 4568/u);
  // the web died behind its edge: up starts it again, and the edge on the declared port is no second copy
  const revive = host(root);
  const cloudflared = path.join(root, '..', `${path.basename(root)}-cloudflared`);
  fs.mkdirSync(cloudflared, { recursive: true });
  t.after(() => fs.rmSync(cloudflared, { recursive: true, force: true }));
  fs.writeFileSync(path.join(cloudflared, 'cert.pem'), 'cert\n');
  fs.writeFileSync(path.join(cloudflared, 't.yml'), 'tunnel: 00000000-0000-0000-0000-000000000000\ncredentials-file: x.json\ningress:\n  - hostname: app.dev.example.com\n    service: http://127.0.0.1:3000\n  - service: http_status:404\n');
  revive.io.env.CLOUDFLARED_HOME = cloudflared;
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], revive, { ...edgeDeps, freePort: async () => 4569, alive: (pid) => pid === 777, commandLine: () => 'node edge-server.mjs', portHolder: (port) => (port === 3000 ? { pid: 777, command: 'node edge-server.mjs' } : null) }), 0, revive.err.join(''));
  assert.match(revive.out.join(''), /process web: started \(pid 4242, watch, behind its edge on backend port 4569\)/u);
  const killed: number[] = [];
  const down = host(root);
  assert.equal(await run(root, ['down', '--env', 'dev/app', '--execute'], down, { alive: () => true, commandLine: (pid) => (pid === 777 ? 'node edge-server.mjs' : 'npx next dev --port 4568'), kill: (pid) => killed.push(pid) }), 0, down.err.join(''));
  assert.ok(killed.includes(777), 'stack down ends the edge');
});

test('a served web behind its edge is rebuilt beside the running one: the old copy ends only once the edge serves the new one, and stays when it never does', async (t) => {
  const SERVED_WEB = TUNNELED.replace(
    '        - {name: web, argv: [npx, next, dev, --port, "${port.web}"], cwd: fe/apps/web, port: web, health: {url: "http://localhost:${port.web}/"}}',
    '        - {name: web, argv: [npx, next, dev, --port, "${port.web}"], cwd: fe/apps/web, port: web, health: {url: "http://localhost:${port.web}/"}, serve: {build: {argv: [npx, next, build]}, argv: [npx, next, start, --port, "${port.web}"]}}',
  );
  const root = app(t, { block: SERVED_WEB });
  const cloudflared = path.join(root, '..', `${path.basename(root)}-cloudflared`);
  fs.mkdirSync(cloudflared, { recursive: true });
  t.after(() => fs.rmSync(cloudflared, { recursive: true, force: true }));
  fs.writeFileSync(path.join(cloudflared, 'cert.pem'), 'cert\n');
  fs.writeFileSync(path.join(cloudflared, 't.yml'), 'tunnel: 00000000-0000-0000-0000-000000000000\ncredentials-file: x.json\ningress:\n  - hostname: app.dev.example.com\n    service: http://127.0.0.1:3000\n  - service: http_status:404\n');
  const edgeDeps = { processTable: () => [], startEdge: async () => ({ pid: 777, command: 'node edge-server.mjs' }) };
  const up = host(root);
  up.io.env.CLOUDFLARED_HOME = cloudflared;
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], up, { ...edgeDeps, freePort: async () => 4567 }), 0, up.err.join(''));
  assert.match(up.out.join(''), /process web: built \(slot a\), started \(pid 4242, built artifact, behind its edge on backend port 4567\)/u);
  const state = path.join(root, '..', `${path.basename(root)}-state`);
  const edgeDir = fs.readdirSync(path.join(state, 'stack'), { recursive: true, withFileTypes: true }).find((entry) => entry.isDirectory() && entry.name === 'edge');
  assert.ok(edgeDir, 'the edge folder exists');
  const edgeFolder = path.join(edgeDir.parentPath, edgeDir.name);
  const owned = (pid: number): string => (pid === 777 ? 'node edge-server.mjs' : 'npx next start --port 4567');
  const dry = host(root);
  assert.equal(await run(root, ['restart', '--env', 'dev/app', '--process', 'web'], dry, { ...edgeDeps, alive: () => true, commandLine: owned }), 0, dry.err.join(''));
  assert.match(dry.out.join(''), /plan build web: npx next build[\s\S]*plan stop web \(pid 4242\) once its edge serves the new copy/u);
  // the edge passed the new copy: the old one ends after the start
  fs.writeFileSync(path.join(edgeFolder, 'web.status.json'), JSON.stringify({ listening: true, backend: 4568, serving: 4568, live: true, detail: '/ answered 200', title: 'demo', at: 'now' }));
  const killed: Array<{ pid: number; calls: number }> = [];
  const swap = host(root);
  assert.equal(await run(root, ['restart', '--env', 'dev/app', '--process', 'web', '--execute'], swap, { ...edgeDeps, freePort: async () => 4568, alive: () => true, commandLine: owned, kill: (pid) => killed.push({ pid, calls: swap.calls.length }) }), 0, swap.err.join(''));
  const build = swap.calls.findIndex((call) => call.args.includes('build'));
  const start = swap.calls.findIndex((call) => call.background);
  assert.ok(build >= 0 && build < start, 'the build runs first');
  assert.equal(swap.calls[build]?.env?.STARCI_SERVE_SLOT, 'b', 'into the other slot than the running web');
  assert.deepEqual(killed.map((kill) => kill.pid), [4242], 'the old web ends');
  assert.ok((killed[0]?.calls ?? 0) > start, 'after the new one started');
  assert.match(swap.out.join(''), /edge web: serves backend port 4568 \(\/ answered 200\); process web: ended the previous copy \(pid 4242\)/u);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(edgeFolder, 'web.backend.json'), 'utf8')), { port: 4568 });
  // the next copy never passes: it ends, the edge points back at the running one, and the restart fails
  const failed: number[] = [];
  const stuck = host(root);
  assert.equal(await run(root, ['restart', '--env', 'dev/app', '--process', 'web', '--execute', '--timeout', '3'], stuck, { ...edgeDeps, freePort: async () => 4569, alive: () => true, commandLine: (pid) => (pid === 777 ? 'node edge-server.mjs' : 'npx next start --port 4568'), kill: (pid) => failed.push(pid) }), 1, stuck.err.join(''));
  assert.deepEqual(failed, [4242], 'only the new copy is ended (its pid, as the fake spawn gives every start)');
  assert.match(stuck.out.join(''), /FAIL {2}edge web: the new copy on backend port 4569 never passed[\s\S]*keeps serving on backend port 4568/u);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(edgeFolder, 'web.backend.json'), 'utf8')), { port: 4568 }, 'the edge is pointed back');
});

test('a second watcher tree of one checkout never survives a start: the earlier tree is ended by its root, other checkouts and the gallery are left alone', async () => {
  const { earlierTrees } = await import('../stack/local-edge.mjs');
  const root = 'D:\\Repositories\\nivoos-lite';
  const api = { argv: ['npx', 'ts-node-dev', '--respawn', '--transpile-only', '--debounce', '1000', '--watch', 'src,apps,../packages/nivoos-sdk/dist', '-r', 'tsconfig-paths/register', 'apps/api/src/main.ts'], cwd: 'be' };
  const tail = '--respawn --transpile-only --debounce 1000 --watch src,apps,../packages/nivoos-sdk/dist -r tsconfig-paths/register apps/api/src/main.ts';
  // The api tree a 13:02 `stack up` started under another state base, still running at 17:00 beside the tree the 16:59 sync started.
  const table = [
    { pid: 59308, ppid: 38228, command: `"C:\\Program Files\\nodejs\\node.exe" "C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npx-cli.js" ts-node-dev ${tail}` },
    { pid: 46688, ppid: 59308, command: `C:\\WINDOWS\\system32\\cmd.exe /d /s /c ts-node-dev ${tail}` },
    { pid: 43172, ppid: 46688, command: `"node"   "D:\\Repositories\\nivoos-lite\\node_modules\\.bin\\\\..\\ts-node-dev\\lib\\bin.js" ${tail}` },
    { pid: 69932, ppid: 43172, command: '"C:\\Program Files\\nodejs\\node.exe" -r C:/Users/x/AppData/Local/Temp/ts-node-dev-hook.js -r tsconfig-paths/register D:\\Repositories\\nivoos-lite\\node_modules\\ts-node-dev\\lib\\wrap.js apps/api/src/main.ts' },
    // a lane worktree of the same app runs the same watcher: another checkout, never touched
    { pid: 81000, ppid: 1, command: `"node" "D:\\starci-lanes\\nivo-x\\node_modules\\.bin\\\\..\\ts-node-dev\\lib\\bin.js" ${tail}` },
  ];
  assert.deepEqual(earlierTrees(table, root, api, new Set()), [59308], 'the whole earlier tree goes by its root, the npx shim');
  assert.deepEqual(earlierTrees(table, root, api, new Set([69932])), [], 'never the tree of the command that runs the start');
  const web = { argv: ['npx', 'next', 'dev', '--port', '${port.web}'], cwd: 'fe/apps/web' };
  const webs = [
    { pid: 27568, ppid: 1, command: '"C:\\Program Files\\nodejs\\node.exe" "C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npx-cli.js" next dev --port 3500' },
    { pid: 19592, ppid: 27568, command: 'C:\\WINDOWS\\system32\\cmd.exe /d /s /c next dev --port 3500' },
    { pid: 73640, ppid: 19592, command: '"node"   "D:\\Repositories\\nivoos-lite\\node_modules\\.bin\\\\..\\next\\dist\\bin\\next" dev --port 3500' },
    // the gallery's own next dev in the same checkout, from its own node_modules
    { pid: 55920, ppid: 1, command: '"node" "D:\\Repositories\\nivoos-lite\\gallery\\node_modules\\.bin\\\\..\\next\\dist\\bin\\next" dev --port 3550' },
  ];
  assert.deepEqual(earlierTrees(webs, root, web, new Set()), [27568], 'a web on another port is the same web: the port is no literal argument');
  // StarCi Next dev, 2026-11-24: the app and the landing both serve `next start` from the checkout's node_modules, and the checkout is named
  // `devstack`, so the landing's guard (literal arguments `next dev`) found the app started a moment before and ended it: app-live never answered.
  const devstack = 'D:\\starci-lanes\\_next\\devstack';
  const served = [
    { pid: 62468, ppid: 65912, command: '"C:\\Program Files\\nodejs\\node.exe" "C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npx-cli.js" next start' },
    { pid: 43796, ppid: 62468, command: 'C:\\WINDOWS\\system32\\cmd.exe /d /s /c next start' },
    { pid: 6040, ppid: 43796, command: '"node"   "D:\\starci-lanes\\_next\\devstack\\node_modules\\.bin\\\\..\\next\\dist\\bin\\next" start' },
  ];
  const landing = { argv: ['npx', 'next', 'dev'], cwd: 'fe/apps/landing' };
  assert.deepEqual(earlierTrees(served, devstack, landing, new Set()), [6040], 'the command line alone cannot tell the app from the landing (`dev` is inside `devstack`)');
  assert.deepEqual(earlierTrees(served, devstack, landing, new Set(), new Set([62468])), [], 'the tree under the pid the record holds for another process (the app, its npx shim) is never ended');
  assert.deepEqual(earlierTrees(served, devstack, landing, new Set(), new Set([6040])), [], 'nor the recorded pid itself');
  assert.deepEqual(earlierTrees(served, devstack, landing, new Set(), new Set([99999])), [6040], 'a recorded pid that runs nothing protects nothing');
});

test('the edge forwards to a web only once its page and Grammar CSS answer, and says the app is updating until then', async (t) => {
  const { spawn } = await import('node:child_process');
  const http = await import('node:http');
  const { fileURLToPath } = await import('node:url');
  const { readEdgeStatus } = await import('../stack/local-edge.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-edge-'));
  // One cleanup, in order: the edge ended and seen gone, the servers closed, then the folder. node:test skips the later after hooks once one throws,
  // so a folder removal the live edge refuses (it rewrites its status file there) must never stand before the kill: the edge would keep the spec alive.
  const servers: Array<import('node:http').Server> = [];
  let edge: import('node:child_process').ChildProcess | undefined;
  t.after(async () => {
    try {
      const running = edge;
      if (running?.pid !== undefined && running.exitCode === null && running.signalCode === null) {
        const gone = new Promise((done) => { running.once('exit', done); });
        running.kill();
        await gone;
      }
    } finally {
      for (const server of servers) { server.close(); server.closeAllConnections(); }
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  let css: { status: number; body: string } = { status: 404, body: '' };
  const page = '<!doctype html><html><head><title>NIVO OS · Hệ điều hành doanh nghiệp</title><link rel="stylesheet" href="/_next/static/chunks/app.css" data-precedence="next"/></head><body>app</body></html>';
  const backend = http.createServer((request, response) => {
    if (request.url === '/_next/static/chunks/app.css') { response.writeHead(css.status, { 'content-type': 'text/css' }); response.end(css.body); return; }
    response.writeHead(200, { 'content-type': 'text/html' }); response.end(page);
  });
  // Every port is the one the OS gave a listening socket, read back from it: a number picked free and bound later can be taken in between.
  const bind = (server: import('node:http').Server): Promise<number> => new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', fail);
      const address = server.address();
      if (address !== null && typeof address === 'object') done(address.port); else fail(new Error('no port'));
    });
  });
  servers.push(backend);
  const backendPort = await bind(backend);
  const config = { listen: 0, backendFile: path.join(dir, 'web.backend.json'), statusFile: path.join(dir, 'web.status.json'), probePath: '/', marker: '.starci-core-icon', title: 'demo' };
  fs.writeFileSync(config.backendFile, JSON.stringify({ port: backendPort }));
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config));
  edge = spawn(process.execPath, [fileURLToPath(new URL('../stack/edge-server.mjs', import.meta.url)), path.join(dir, 'config.json')], { stdio: 'ignore' });
  const status = (): { listening?: boolean; live?: boolean; detail?: string } => { try { return JSON.parse(fs.readFileSync(config.statusFile, 'utf8')) as { listening?: boolean; live?: boolean; detail?: string }; } catch { return {}; } };
  const until = async (ok: () => boolean, what: string): Promise<void> => {
    for (let waited = 0; waited < 15_000; waited += 100) { if (ok()) return; await new Promise((done) => setTimeout(done, 100)); }
    assert.fail(`${what}: ${JSON.stringify(status())}`);
  };
  // The edge listens on port 0 and writes the port it bound into its status file.
  await until(() => typeof readEdgeStatus(config.statusFile)?.port === 'number', 'the edge listens');
  const listen = readEdgeStatus(config.statusFile)?.port as number;
  const get = async (): Promise<{ status: number; body: string }> => { const response = await fetch(`http://127.0.0.1:${listen}/inbox`, { signal: AbortSignal.timeout(5000) }); return { status: response.status, body: await response.text() }; };
  await until(() => status().detail === 'stylesheet /_next/static/chunks/app.css answered 404', 'a page whose CSS is not built yet is probed');
  const holding = await get();
  assert.equal(holding.status, 503);
  assert.match(holding.body, /NIVO OS đang cập nhật, tải lại sau vài giây/u);
  assert.match(holding.body, /http-equiv="refresh"/u);
  css = { status: 200, body: '.starci-core-icon-button{opacity:1}' };
  await until(() => status().detail === 'no linked stylesheet holds .starci-core-icon', 'CSS without the Grammar icon rule is not whole');
  assert.equal((await get()).status, 503);
  css = { status: 200, body: '.starci-core-icon{inline-size:1em}' };
  await until(() => status().live === true, 'the whole page goes live');
  const live = await get();
  assert.equal(live.status, 200);
  assert.equal(live.body, page, 'live, the edge forwards to the web as it is');
  // a restart points the edge at a new backend that is not whole yet: the old one keeps answering until the new one passed
  let nextCss: { status: number; body: string } = { status: 404, body: '' };
  const nextPage = page.replace('<body>app</body>', '<body>next</body>');
  const successor = http.createServer((request, response) => {
    if (request.url === '/_next/static/chunks/app.css') { response.writeHead(nextCss.status, { 'content-type': 'text/css' }); response.end(nextCss.body); return; }
    response.writeHead(200, { 'content-type': 'text/html' }); response.end(nextPage);
  });
  servers.push(successor);
  const successorPort = await bind(successor);
  fs.writeFileSync(config.backendFile, JSON.stringify({ port: successorPort }));
  await until(() => /keeps serving/u.test(status().detail ?? ''), 'the new backend is probed while the old one serves');
  const during = await get();
  assert.equal(during.status, 200, 'no updating page during the swap');
  assert.equal(during.body, page, 'the old backend still answers');
  nextCss = { status: 200, body: '.starci-core-icon{inline-size:1em}' };
  await until(() => status().live === true, 'the new backend goes live');
  assert.equal((await get()).body, nextPage, 'the edge forwards to the new backend');
  backend.close();
  backend.closeAllConnections();
  assert.equal((await get()).status, 200, 'the old backend ending changes nothing once the edge moved');
  successor.close();
  successor.closeAllConnections();
  await until(() => status().live === false, 'a web that stops answering sends the edge back to the updating page');
  assert.equal((await get()).status, 503);
});

function customImage(root: string, hostName?: string): void {
  const dir = path.join(root, '.starcistacks');
  if (hostName) fs.appendFileSync(path.join(dir, 'application-stacks.yaml'), `images:\n  devRegistry: {host: "${hostName}"}\n`);
  fs.writeFileSync(path.join(dir, 'dev/app/infra/compose/compose.yaml'), 'services:\n  db: {build: ., image: external.invalid/db}\n  mail: {image: mail}\n');
}

test('a dev build needs a declared loopback registry, even for up, and takes no remote builder', async (t) => {
  for (const name of [undefined, 'registry.starci.org', '127.0.0.1:65536', '127.0.0.1:5000/other', 'localhost:5000']) {
    const root = app(t);
    customImage(root, name);
    for (const action of ['build', 'up', 'prepare']) {
      const h = host(root);
      assert.equal(await run(root, [action, '--env', 'dev/app', '--execute'], h), 2);
      assert.match(h.err.join(''), /images\.devRegistry\.host/u);
      assert.equal(h.calls.length, 0);
    }
  }
  const root = app(t);
  customImage(root, '127.0.0.1:5000');
  const h = host(root);
  assert.equal(await run(root, ['build', '--env', 'dev/app', '--builder-host', 'remote'], h), 2);
  assert.equal(h.calls.length, 0);
});

test('dev builds only custom images, publishes to the declared host, and starts the same image without a second build', async (t) => {
  const root = app(t);
  customImage(root, '127.0.0.1:5000');
  const dry = host(root);
  assert.equal(await run(root, ['build', '--env', 'dev/app'], dry), 0);
  assert.match(dry.out.join(''), /127\.0\.0\.1:5000\/demo\/db:/u);
  assert.equal(dry.calls.length, 0);
  for (const action of ['build', 'up', 'prepare']) {
    const h = host(root);
    Object.assign(h.io.env, { DOCKER_HOST: 'ssh://remote', DOCKER_CONTEXT: 'remote', BUILDKIT_HOST: 'tcp://remote', BUILDX_BUILDER: 'remote' });
    assert.equal(await run(root, [action, '--env', 'dev/app', '--execute'], h), 0, h.err.join(''));
    const calls = h.calls.filter((call) => call.command === 'docker' && call.args.some((arg) => ['build', 'push', 'up'].includes(arg)));
    assert.deepEqual(calls.map((call) => call.args.slice(-2)), [['build', 'db'], ['push', '127.0.0.1:5000/demo/db:dev-app'], ...(action === 'up' ? [['--no-build', 'db']] : [])]);
    for (const call of h.calls.filter((item) => item.command === 'docker')) {
      assert.equal(call.env?.DOCKER_CONTEXT, 'default');
      assert.equal(call.env?.BUILDX_BUILDER, 'default');
      assert.ok(!call.env?.DOCKER_HOST && !call.env?.BUILDKIT_HOST);
    }
  }
});

test('a failed push stops before startup and removes the temporary local image override', async (t) => {
  const root = app(t);
  customImage(root, '127.0.0.1:5000');
  const h = host(root);
  const spawn = h.io.spawn;
  let override = '';
  h.io.spawn = ((command: string, args: readonly string[], options: { env?: NodeJS.ProcessEnv; background?: boolean } = {}) => {
    if (command === 'docker' && args.includes('build')) {
      override = String(args[args.lastIndexOf('-f') + 1]);
      assert.deepEqual(JSON.parse(fs.readFileSync(override, 'utf8')), { services: { db: { image: '127.0.0.1:5000/demo/db:dev-app', pull_policy: 'never' } } });
    }
    if (command === 'docker' && args[0] === 'push') return { status: 1, stdout: '', stderr: 'private detail' };
    return spawn(command, args, options);
  }) as Spawn;
  assert.equal(await run(root, ['up', '--env', 'dev/app', '--execute'], h), 1);
  assert.match(h.err.join(''), /push failed/u);
  assert.doesNotMatch(h.err.join(''), /private detail/u);
  assert.ok(override && !fs.existsSync(override));
  assert.equal(h.calls.some((call) => call.args.includes('up')), false);
});
