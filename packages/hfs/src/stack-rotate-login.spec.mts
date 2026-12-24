// A database login is rotated on the server of a k3s environment and no one sees the password (stack/rotate-login.mts). Two layers are proved:
// the verb against a fake SSH runner (dry run, what is asked of the server, the workloads restarted), and the generated script itself, run by a real
// bash against a fake kubectl, so what the password touches (argv, stdin, output) is read from the real thing and not from the script's text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadDeployConfig } from '../stack/config.mjs';
import { stackContext } from '../stack/context.mjs';
import { stackMain } from '../stack/cli.mjs';
import { rotateLogin, rotateScript } from '../stack/rotate-login.mjs';
import type { Runner } from '../stack/remote.mjs';

const DECLARATION = `schema: starci/application-stacks
stacks:
  control: {summary: the control plane}
environments:
  prod/control:
    status: supported
    runtime: k3s
    components: {}
    runbook: README.md
    secrets: []
    deploy:
      kind: k3s
      remote: {host: nivo-vps, sealed: vps}
      k3s:
        namespace: nivoos
        chart: charts/nivo-control
        values: [infra/k3s/values.yaml]
      images:
        landing: {app: landing}
      verify:
        http:
          - {name: landing, url: "https://nivo.vn/", status: 200}
`;

const roots: string[] = [];
test.after(() => { for (const root of roots) fs.rmSync(root, { recursive: true, force: true }); });

const PASSWORD_SHAPE = /[0-9a-f]{32,}/u;
const b64 = (text: string): string => Buffer.from(text).toString('base64');
const unb64 = (text: string): string => Buffer.from(text, 'base64').toString('utf8');

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-rotate-'));
  roots.push(root);
  const write = (file: string, text: string): void => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
  write('hfs.json', JSON.stringify({ project: 'nivo' }));
  write('.starcistacks/application-stacks.yaml', DECLARATION);
  write('.starcistacks/prod/control/README.md', '# control\n');
  write('.starcistacks/prod/control/infra/k3s/values.yaml', 'replicas: 1\n');
  write('.starcistacks/prod/control/secrets/vps.enc.yaml', 'sops: {}\n');
  write('charts/nivo-control/Chart.yaml', 'apiVersion: v2\nname: nivo-control\nversion: 0.1.0\n');
  const out: string[] = [];
  const ctx = stackContext({ cwd: root, env: {}, sops: { decrypt: () => ({}), updateKeys: () => {} }, stdout: (text) => out.push(text), stderr: (text) => out.push(text), sleep: async () => {} });
  return { root, ctx, config: loadDeployConfig({ repoRoot: root, env: 'prod/control' }), out };
}

const deployment = (name: string, secret: string | null, how: 'env' | 'envFrom' | 'volume' = 'env', kind = 'Deployment') => ({
  kind, metadata: { name },
  spec: { template: { spec: {
    containers: [{ name: 'app', env: secret && how === 'env' ? [{ name: 'URL', valueFrom: { secretKeyRef: { name: secret, key: 'K' } } }] : [], envFrom: secret && how === 'envFrom' ? [{ secretRef: { name: secret } }] : [] }],
    volumes: secret && how === 'volume' ? [{ name: 'v', secret: { secretName: secret } }] : [],
  } } },
});

/** A runner that records every command and its stdin and answers the workload list; `bash -s` answers `script` (ok by default). */
function fakeRunner(items: unknown[] = [], script: { status: number; stdout?: string; stderr?: string } = { status: 0, stdout: 'rotated role=launch secret=license-db\n' }) {
  const calls: Array<{ command: string; input: string | undefined }> = [];
  const run = ((command: string, options: { input?: string | undefined } = {}) => {
    calls.push({ command, input: options.input });
    if (command === 'bash -s') return { status: script.status, stdout: script.stdout ?? '', stderr: script.stderr ?? '' };
    if (command.includes('kubectl get deployments,statefulsets')) return { status: 0, stdout: JSON.stringify({ items }), stderr: '' };
    return { status: 0, stdout: '', stderr: '' };
  }) as Runner;
  run.cleanup = () => {};
  run.notes = [];
  run.argv = () => ({ command: 'ssh', args: [], env: {} });
  return { calls, deps: { ssh: run } };
}

const OPTIONS = { role: 'launch', secret: 'license-db', keys: ['LAUNCH_DB_URL'], dbService: 'control-db', execute: true };

test('a dry run names the role, the secret and the keys and reaches no server', async () => {
  const { ctx, config } = setup();
  const { calls, deps } = fakeRunner();
  const result = await rotateLogin(ctx, config, { ...OPTIONS, keys: ['LICENSING_DB_URL', 'LAUNCH_DB_URL'], execute: false }, deps);
  assert.equal(result.ok, true);
  assert.equal(calls.length, 0);
  assert.equal(result.data?.rotated, false);
  const text = result.lines.join('\n');
  assert.match(text, /dry run: would rotate-login: role launch of control-db in nivoos/);
  assert.match(text, /keys LICENSING_DB_URL, LAUNCH_DB_URL/);
  assert.match(text, /nothing was changed; add --execute/);
});

test('the inputs are judged before any server is reached', async () => {
  const { ctx, config } = setup();
  const { calls, deps } = fakeRunner();
  for (const bad of [{ role: 'Launch; drop' }, { role: undefined }, { secret: "x'y" }, { keys: [] }, { keys: ['A', 'A'] }, { keys: ['A B'] }, { dbService: undefined }, { superuser: 'a b' }]) {
    await assert.rejects(rotateLogin(ctx, config, { ...OPTIONS, ...bad }, deps), /STACK_USAGE/);
  }
  assert.equal(calls.length, 0);
});

test('--execute sends one script over bash -s that makes the password there, and restarts only the workloads that read the secret', async () => {
  const { ctx, config } = setup();
  const items = [
    deployment('control-api', 'license-db'), deployment('worker', 'license-db', 'envFrom'), deployment('mounted', 'license-db', 'volume'), deployment('other', 'another-secret'),
    deployment('control-db', 'license-db', 'env', 'StatefulSet'), deployment('stateful-reader', 'license-db', 'env', 'StatefulSet'),
  ];
  const { calls, deps } = fakeRunner(items);
  const result = await rotateLogin(ctx, config, OPTIONS, deps);
  assert.equal(result.ok, true, result.lines.join('\n'));
  assert.equal(calls[0]!.command, 'bash -s');
  const script = calls[0]!.input as string;
  assert.match(script, /openssl rand -hex 32/);
  assert.match(script, /ALTER ROLE/);
  assert.match(script, /k exec -i --namespace "\$ns" "statefulset\/\$db" -- psql/);
  assert.match(script, /--patch-file \/dev\/stdin/);
  const restarts = calls.map(({ command }) => command).filter((command) => command.includes('rollout restart'));
  assert.deepEqual(restarts.map((command) => /restart '([^']+)'/u.exec(command)?.[1]), ['deployment/control-api', 'deployment/worker', 'deployment/mounted', 'statefulset/stateful-reader']);
  assert.deepEqual(result.data?.restarted, ['control-api', 'worker', 'mounted', 'stateful-reader']);
  for (const call of calls) assert.equal(PASSWORD_SHAPE.test(call.command), false, 'no password-like value in a command line');
  assert.equal(PASSWORD_SHAPE.test(script), false);
  assert.equal(PASSWORD_SHAPE.test(JSON.stringify(result)), false);
});

test('--skip-restart leaves the workloads alone and says so', async () => {
  const { ctx, config } = setup();
  const { calls, deps } = fakeRunner([deployment('control-api', 'license-db')]);
  const result = await rotateLogin(ctx, config, { ...OPTIONS, skipRestart: true }, deps);
  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.match(result.lines.join('\n'), /not restarted \(--skip-restart\)/);
});

test('a failing script is a refusal that carries names only, with URL logins and 64-hex runs masked', async () => {
  const { ctx, config } = setup();
  const leak = 'ab'.repeat(32);
  const { deps } = fakeRunner([], { status: 1, stderr: `ERROR: role "launch" does not exist\npostgres://launch:${leak}@db:5432/x\nraw ${leak}\n` });
  await assert.rejects(rotateLogin(ctx, config, OPTIONS, deps), (error: Error) => {
    assert.match(error.message, /STACK_ROTATE_LOGIN/);
    assert.match(error.message, /does not exist/);
    assert.equal(error.message.includes(leak), false);
    return true;
  });
});

test('the CLI takes the flags of rotate-login and no other verb takes them; a dry run through it prints names', async () => {
  const { root } = setup();
  let out = '';
  let err = '';
  const io = { cwd: root, env: {}, stdout: (text: string) => { out += text; }, stderr: (text: string) => { err += text; } };
  assert.equal(await stackMain(['rotate-login', '--env', 'prod/control', '--role', 'launch', '--secret', 'license-db', '--keys', 'A_URL,B_URL', '--db-service', 'control-db', '--json'], io), 0, err);
  const printed = JSON.parse(out);
  assert.deepEqual([printed.role, printed.secret, printed.keys, printed.rotated], ['launch', 'license-db', ['A_URL', 'B_URL'], false]);
  assert.equal(await stackMain(['deploy', '--env', 'prod/control', '--role', 'launch'], io), 2);
  assert.match(err, /stack deploy takes no --role/);
  err = '';
  assert.equal(await stackMain(['rotate-login', '--env', 'prod/control', '--role', 'launch'], io), 2);
  assert.match(err, /STACK_USAGE: stack rotate-login takes --secret/);
});

// --- the script itself, run by a real bash against a fake kubectl ---------------------------------------------------------------------------------

const bashFound = spawnSync('bash', ['-c', 'true']).status === 0;
const FAKE_KUBECTL = `#!/bin/bash
printf '%s\\n' "$*" >> "$LOG/argv.log"
case "$1" in
  get)
    key=$(printf '%s' "\${@: -1}" | sed 's/.*"\\(.*\\)".*/\\1/')
    [ -f "$STORE/$key" ] && cat "$STORE/$key"
    exit 0 ;;
  exec)
    cat > "$LOG/psql.stdin"
    if [ -n "\${PSQL_FAIL:-}" ]; then
      { echo 'ERROR:  role "launch" does not exist'; echo 'LINE 3: ALTER ROLE "launch" PASSWORD '"'"'leak'"'"';'; sed -n 3p "$LOG/psql.stdin"; } >&2
      exit 1
    fi
    exit 0 ;;
  patch)
    cat > "$LOG/patch.stdin"
    exit 0 ;;
esac
exit 0
`;

function realRun(urls: Record<string, string>, extra: Record<string, string> = {}, input: Partial<Parameters<typeof rotateScript>[1]> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-rotate-sh-'));
  roots.push(dir);
  const bin = path.join(dir, 'bin');
  const store = path.join(dir, 'store');
  const log = path.join(dir, 'log');
  for (const folder of [bin, store, log]) fs.mkdirSync(folder);
  fs.writeFileSync(path.join(bin, 'kubectl'), FAKE_KUBECTL, { mode: 0o755 });
  for (const [key, url] of Object.entries(urls)) fs.writeFileSync(path.join(store, key), b64(url));
  const { config } = setup();
  const script = rotateScript(config.k3s!, { role: 'launch', secret: 'license-db', keys: Object.keys(urls), db: 'control-db', superuser: 'postgres', rename: false, ...input });
  const ran = spawnSync('bash', ['-s'], { input: script, encoding: 'utf8', env: { ...process.env, PATH: `${bin.replaceAll('\\', '/')}${path.delimiter}${process.env.PATH}`, LOG: log.replaceAll('\\', '/'), STORE: store.replaceAll('\\', '/'), ...extra } });
  const read = (name: string): string | null => (fs.existsSync(path.join(log, name)) ? fs.readFileSync(path.join(log, name), 'utf8') : null);
  return { ran, argv: read('argv.log') ?? '', psql: read('psql.stdin'), patch: read('patch.stdin') };
}

test('the script: the password is made there, set over stdin, patched into the URLs, and appears in no argument and no output', { skip: !bashFound }, () => {
  const { ran, argv, psql, patch } = realRun({
    LAUNCH_DB_URL: 'postgres://launch:oldpass@license-db.nivoos.svc:5432/launch?sslmode=disable',
    OTHER_URL: 'postgresql://launch:older@pgbouncer:6432/launch',
  });
  assert.equal(ran.status, 0, `${ran.stderr}`);
  assert.equal(ran.stdout.trim(), 'rotated role=launch secret=license-db');
  assert.equal(ran.stderr, '');
  const password = /ALTER ROLE "launch" PASSWORD '([0-9a-f]{64})';/u.exec(psql ?? '')?.[1];
  assert.ok(password, 'the statement went in on stdin');
  assert.match(psql ?? '', /SET log_statement = 'none';/);
  const patched = JSON.parse(patch ?? '{}').data as Record<string, string>;
  assert.deepEqual(Object.keys(patched), ['LAUNCH_DB_URL', 'OTHER_URL']);
  assert.equal(unb64(patched.LAUNCH_DB_URL!), `postgres://launch:${password}@license-db.nivoos.svc:5432/launch?sslmode=disable`);
  assert.equal(unb64(patched.OTHER_URL!), `postgresql://launch:${password}@pgbouncer:6432/launch`);
  assert.equal(argv.includes(password), false, 'the password is in no kubectl argument');
  assert.equal(PASSWORD_SHAPE.test(argv), false);
  assert.equal(PASSWORD_SHAPE.test(`${ran.stdout}${ran.stderr}`), false);
  assert.match(argv, /exec -i --namespace nivoos statefulset\/control-db -- psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres/);
});

test('the script: two runs make two passwords', { skip: !bashFound }, () => {
  const urls = { LAUNCH_DB_URL: 'postgres://launch:old@h:5432/launch' };
  const first = /PASSWORD '([0-9a-f]{64})'/u.exec(realRun(urls).psql ?? '')?.[1];
  const second = /PASSWORD '([0-9a-f]{64})'/u.exec(realRun(urls).psql ?? '')?.[1];
  assert.ok(first && second && first !== second);
});

test('the script: a URL that logs in as another role is refused without --rename and nothing is changed; --rename rewrites the login', { skip: !bashFound }, () => {
  const urls = { LAUNCH_DB_URL: 'postgres://old_launch:oldpass@h:5432/launch' };
  const refused = realRun(urls);
  assert.notEqual(refused.ran.status, 0);
  assert.match(refused.ran.stderr, /logs in as another role than launch: add --rename/);
  assert.equal(refused.psql, null);
  assert.equal(refused.patch, null);
  const renamed = realRun(urls, {}, { rename: true });
  assert.equal(renamed.ran.status, 0, renamed.ran.stderr);
  const password = /PASSWORD '([0-9a-f]{64})'/u.exec(renamed.psql ?? '')?.[1];
  assert.equal(unb64(JSON.parse(renamed.patch ?? '{}').data.LAUNCH_DB_URL), `postgres://launch:${password}@h:5432/launch`);
});

test('the script: a missing key or a value that is no URL with a login changes nothing', { skip: !bashFound }, () => {
  const missing = realRun({ LAUNCH_DB_URL: 'postgres://launch:old@h/x' }, {}, { keys: ['LAUNCH_DB_URL', 'NOT_THERE'] });
  assert.notEqual(missing.ran.status, 0);
  assert.match(missing.ran.stderr, /secret license-db has no key NOT_THERE/);
  assert.equal(missing.psql, null);
  const plain = realRun({ LAUNCH_DB_URL: 'postgres://h:5432/launch' });
  assert.notEqual(plain.ran.status, 0);
  assert.match(plain.ran.stderr, /has no login in its URL/);
  assert.equal(plain.psql, null);
  assert.equal(plain.patch, null);
});

test('the script: a failing ALTER ROLE leaves the Secret alone and prints no password, even when psql echoes the statement', { skip: !bashFound }, () => {
  const { ran, psql, patch } = realRun({ LAUNCH_DB_URL: 'postgres://launch:old@h:5432/launch' }, { PSQL_FAIL: '1' });
  assert.notEqual(ran.status, 0);
  assert.match(ran.stderr, /ERROR: {2}role "launch" does not exist/);
  assert.match(ran.stderr, /ALTER ROLE launch failed: nothing was changed/);
  assert.equal(PASSWORD_SHAPE.test(`${ran.stdout}${ran.stderr}`), false);
  assert.ok(psql !== null);
  assert.equal(patch, null);
});
