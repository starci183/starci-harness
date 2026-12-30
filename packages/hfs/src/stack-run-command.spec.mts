// A declared one-shot command runs in a k3s workload with a password made on the server on its stdin, and the password comes back only encrypted with
// age (stack/run-command.mts). Three layers are proved: the declaration (`deploy.k3s.commands`, judged by `stacks-deploy-config-invalid`'s normalizeDeploy), the verb against a
// fake SSH runner (the arguments, the dry run, what is asked of the server), and the generated script itself, run by a real bash against a fake kubectl
// and a fake age, so where the password goes (argv, stdin, output) is read from the real thing and not from the script's text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadDeployConfig } from '../stack/config.mjs';
import { stackContext } from '../stack/context.mjs';
import { stackMain } from '../stack/cli.mjs';
import { stacksDeployFindings } from '../runtime/scripts/hfs/rules/stacks-deploy.mjs';
import { OUTPUT_MARK, WITHHELD_MARK, commandArgv, parseArgs, readAnswer, readOutput, runCommand, runCommandScript } from '../stack/run-command.mjs';
import { USER_AGE_PATH, userAgeInstallScript } from '../stack/age-install.mjs';
import type { Runner } from '../stack/remote.mjs';
import crypto from 'node:crypto';

const OWNER = 'age173qfq7f776syam9tpkyfej0h2jjt6rc4ha7r38ez40n5mn0lwyaqp9ejt7';
const CI = 'age12tq5yx6vzsa0m2wk2gvc6c9s7xhfng8wace9pxx4x46zht4nt5eqrcxkyf';
const COMMANDS = `        commands:
          staff-bootstrap:
            deployment: control-license
            container: license
            argv: [node, be/dist/apps/license/src/staff-cli.js, staff:bootstrap]
            args: {username: token, name: text}
            stdin: generated-password
            recipients: [${OWNER}, ${CI}]
`;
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
      remote: {host: control-vps, sealed: vps}
      k3s:
        namespace: control
        chart: charts/control
        values: [infra/k3s/values.yaml]
${COMMANDS}      images:
        landing: {app: landing}
`;

const roots: string[] = [];
test.after(() => { for (const root of roots) fs.rmSync(root, { recursive: true, force: true }); });

function setup(change: (text: string) => string = (text) => text) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-run-command-'));
  roots.push(root);
  const write = (file: string, text: string): void => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
  write('hfs.json', JSON.stringify({ project: 'app' }));
  write('.starcistacks/application-stacks.yaml', change(DECLARATION));
  write('.starcistacks/prod/control/README.md', '# control\n');
  write('.starcistacks/prod/control/infra/k3s/values.yaml', 'replicas: 1\n');
  write('.starcistacks/prod/control/secrets/vps.enc.yaml', 'sops: {}\n');
  write('charts/control/Chart.yaml', 'apiVersion: v2\nname: control\nversion: 0.1.0\n');
  const ctx = stackContext({ cwd: root, env: {}, sops: { decrypt: () => ({}), updateKeys: () => {} }, stdout: () => {}, stderr: () => {}, sleep: async () => {} });
  return { root, ctx, config: () => loadDeployConfig({ repoRoot: root, env: 'prod/control' }) };
}
const problems = (change: (text: string) => string): string => {
  const { root } = setup(change);
  return stacksDeployFindings({ repoRoot: root, repo: { kind: 'app' }, isRoot: true } as Parameters<typeof stacksDeployFindings>[0]).map((finding) => finding.message).join('\n');
};

const ARMOR = '-----BEGIN AGE ENCRYPTED FILE-----\nYWdlLWVuY3J5cHRpb24ub3JnL3YxCi0+IFgyNTUxOSBmYWtl\n-----END AGE ENCRYPTED FILE-----';

/** A runner that records every command and its stdin; `bash -s` answers `script`. */
function fakeRunner(script: { status: number; stdout?: string; stderr?: string } = { status: 0, stdout: `${ARMOR}\n${OUTPUT_MARK}\ncreated admin thay (id-1)\n` }) {
  const calls: Array<{ command: string; input: string | undefined }> = [];
  const run = ((command: string, options: { input?: string | undefined } = {}) => {
    calls.push({ command, input: options.input });
    if (command === 'bash -s') return { status: script.status, stdout: script.stdout ?? '', stderr: script.stderr ?? '' };
    return { status: 0, stdout: '', stderr: '' };
  }) as Runner;
  run.cleanup = () => {};
  run.notes = [];
  run.argv = () => ({ command: 'ssh', args: [], env: {} });
  return { calls, deps: { ssh: run } };
}

// --- the declaration ------------------------------------------------------------------------------------------------------------------------------

test('`stacks-deploy-config-invalid` admits a declared command and normalises it; a broken declaration is a finding at its field', () => {
  assert.equal(problems((text) => text), '');
  const { config } = setup();
  assert.deepEqual(config().k3s?.commands['staff-bootstrap'], {
    deployment: 'control-license', container: 'license', argv: ['node', 'be/dist/apps/license/src/staff-cli.js', 'staff:bootstrap'],
    args: { username: 'token', name: 'text' }, stdin: 'generated-password', recipients: [OWNER, CI],
  });
  assert.match(problems((text) => text.replace('stdin: generated-password', 'stdin: env')), /commands\.staff-bootstrap\.stdin: must be generated-password/);
  assert.match(problems((text) => text.replace(`[${OWNER}, ${CI}]`, '[]')), /recipients: must list 1 to 16 distinct age public keys/);
  assert.match(problems((text) => text.replace(`[${OWNER}, ${CI}]`, `[${OWNER}, ${OWNER}]`)), /recipients: must list 1 to 16 distinct/);
  assert.match(problems((text) => text.replace(`${CI}]`, 'ssh-ed25519]')), /recipients\[1\]: must match/);
  assert.match(problems((text) => text.replace('staff:bootstrap]', '"staff:bootstrap; rm -rf /"]')), /argv\[2\]: must match/);
  assert.match(problems((text) => text.replace('name: text}', 'name: shell}')), /args\.name: must be one of token, text/);
  assert.match(problems((text) => text.replace('deployment: control-license', 'deployment: Control_License')), /commands\.staff-bootstrap\.deployment/);
  assert.match(problems((text) => text.replace('            container: license\n', '            container: license\n            shell: true\n')), /staff-bootstrap/);
  assert.match(problems((text) => text.replace('args: {username: token', 'args: {staff:bootstrap: token')), /args/);
});

// --- the arguments ----------------------------------------------------------------------------------------------------------------------------------

test('--arg pairs: a key= word starts a pair, the next words continue its value, one --arg may hold several pairs', () => {
  assert.deepEqual(parseArgs(['username=thay name=Thầy Hiền']), { username: 'thay', name: 'Thầy Hiền' });
  assert.deepEqual(parseArgs(['username=thay', 'name=Thay']), { username: 'thay', name: 'Thay' });
  assert.deepEqual(parseArgs([]), {});
  assert.throws(() => parseArgs(['thay']), /STACK_USAGE/);
  assert.throws(() => parseArgs(['username=a username=b']), /gives username twice/);
});

test('only a declared command runs, with exactly its declared arguments, each checked against its kind and passed as two argv entries', () => {
  const { config } = setup();
  const declared = config().k3s!.commands;
  const { argv } = commandArgv('staff-bootstrap', declared, { username: 'thay', name: 'Thầy Hiền' });
  assert.deepEqual(argv, ['node', 'be/dist/apps/license/src/staff-cli.js', 'staff:bootstrap', '--username', 'thay', '--name', 'Thầy Hiền']);
  assert.throws(() => commandArgv('reset-everything', declared, {}), /STACK_RUN_COMMAND_UNDECLARED: reset-everything is not a command of deploy\.k3s\.commands \(declared: staff-bootstrap\)/);
  assert.throws(() => commandArgv(undefined, declared, {}), /STACK_USAGE/);
  assert.throws(() => commandArgv('staff-bootstrap', declared, { username: 'thay', name: 'Thay', role: 'root' }), /STACK_RUN_COMMAND_ARG: staff-bootstrap takes no role/);
  assert.throws(() => commandArgv('staff-bootstrap', declared, { username: 'thay' }), /needs --arg name=<text>/);
  for (const bad of ['th ay', '-rf', '--admin', 'a;b', '$(id)', 'a'.repeat(65), '']) assert.throws(() => commandArgv('staff-bootstrap', declared, { username: bad, name: 'Thay' }), /STACK_RUN_COMMAND_ARG: username must match/, bad);
  for (const bad of ['Thay  Hien', ' Thay', 'Thay;rm', "Th'ay", 'Thay\nX', '-x', 'a'.repeat(81), 'x=y']) assert.throws(() => commandArgv('staff-bootstrap', declared, { username: 'thay', name: bad }), /STACK_RUN_COMMAND_ARG: name must be/, bad);
});

// --- the verb -----------------------------------------------------------------------------------------------------------------------------------------

test('a dry run names the command, the argv and the recipients and reaches no server', async () => {
  const { ctx, config } = setup();
  const { calls, deps } = fakeRunner();
  const result = await runCommand(ctx, config(), { command: 'staff-bootstrap', args: ['username=thay name=Thay'] }, deps);
  assert.equal(result.ok, true);
  assert.equal(calls.length, 0);
  assert.equal(result.data?.ran, false);
  const text = result.lines.join('\n');
  assert.match(text, /dry run: would run-command: staff-bootstrap in deployment\/control-license \(container license\) of control: kubectl exec -i -- node be\/dist\/apps\/license\/src\/staff-cli\.js staff:bootstrap --username thay --name Thay/);
  assert.match(text, new RegExp(`2 recipients: ${OWNER}, ${CI}`));
  assert.match(text, /nothing was run; add --execute/);
});

test('the arguments are judged before any server is reached', async () => {
  const { ctx, config } = setup();
  const { calls, deps } = fakeRunner();
  for (const [options, code] of [
    [{ command: 'nope', args: [] }, /STACK_RUN_COMMAND_UNDECLARED/],
    [{ command: 'staff-bootstrap', args: ['username=thay name=Thay extra=1'] }, /STACK_RUN_COMMAND_ARG/],
    [{ command: 'staff-bootstrap', args: ['username=th;ay name=Thay'] }, /STACK_RUN_COMMAND_ARG/],
    [{ command: 'staff-bootstrap', args: ['name=Thay'] }, /STACK_RUN_COMMAND_ARG/],
  ] as const) await assert.rejects(runCommand(ctx, config(), { ...options, args: [...options.args], execute: true }, deps), code);
  assert.equal(calls.length, 0);
});

test('--execute sends one script over bash -s and prints the armor and the command output, never a password', async () => {
  const { ctx, config } = setup();
  const { calls, deps } = fakeRunner();
  const result = await runCommand(ctx, config(), { command: 'staff-bootstrap', args: ['username=thay', 'name=Thay'], execute: true }, deps);
  assert.equal(result.ok, true, result.lines.join('\n'));
  assert.deepEqual(calls.map((call) => call.command), [`${USER_AGE_PATH}; command -v age >/dev/null 2>&1`, 'bash -s']);
  const script = calls[1]!.input as string;
  assert.ok(script.includes(USER_AGE_PATH), 'the script finds the user-owned age after PATH');
  assert.match(script, /head -c 96 \/dev\/urandom/);
  assert.match(script, /k exec -i --namespace "\$ns" "\$target"/);
  assert.match(script, new RegExp(`recipients=\\(-r '${OWNER}' -r '${CI}'\\)`));
  assert.match(script, /cmd=\('node' 'be\/dist\/apps\/license\/src\/staff-cli\.js' 'staff:bootstrap' '--username' 'thay' '--name' 'Thay'\)/);
  assert.equal(result.data?.ciphertext, ARMOR);
  assert.deepEqual(result.data?.output, ['created admin thay (id-1)']);
  const text = result.lines.join('\n');
  assert.match(text, /output: created admin thay \(id-1\)/);
  assert.ok(text.includes(ARMOR));
});

/** A runner for a server whose deploy user has no age and no passwordless sudo: age appears once the no-sudo install ran (or never, `installs: false`). */
function noSudoRunner(installs = true) {
  const calls: Array<{ command: string; input: string | undefined }> = [];
  let installed = false;
  const run = ((command: string, options: { input?: string | undefined } = {}) => {
    calls.push({ command, input: options.input });
    if (command.startsWith('sudo')) return { status: 1, stdout: '', stderr: 'sudo: a password is required' };
    if (command.endsWith('command -v age >/dev/null 2>&1')) return { status: installed ? 0 : 1, stdout: '', stderr: '' };
    if (command === 'bash -s' && options.input === userAgeInstallScript()) {
      installed = installs;
      return installs ? { status: 0, stdout: '', stderr: '' } : { status: 1, stdout: '', stderr: 'the age archive does not match its pinned sha256: nothing was installed' };
    }
    if (command === 'bash -s') return { status: 0, stdout: `${ARMOR}\n${OUTPUT_MARK}\ncreated admin thay (id-1)\n`, stderr: '' };
    return { status: 1, stdout: '', stderr: `unexpected: ${command}` };
  }) as Runner;
  run.cleanup = () => {};
  run.notes = [];
  run.argv = () => ({ command: 'ssh', args: [], env: {} });
  return { calls, deps: { ssh: run } };
}

test('no age and no passwordless sudo: age is installed into the user\'s own folder without sudo, then the command runs', async () => {
  const { ctx, config } = setup();
  const { calls, deps } = noSudoRunner();
  const result = await runCommand(ctx, config(), { command: 'staff-bootstrap', args: ['username=thay name=Thay'], execute: true }, deps);
  assert.equal(result.ok, true, result.lines.join('\n'));
  assert.match(result.lines.join('\n'), /installed the official static age v1\.2\.1 \(sha256 verified\) into \$HOME\/\.local\/share\/starci\/bin, no sudo/);
  for (const call of calls) assert.equal(/\bsudo\b/u.test(`${call.command}\n${call.input ?? ''}`), false, `no sudo is asked for: ${call.command}`);
  assert.deepEqual(calls.map((call) => call.input === userAgeInstallScript() ? 'install' : call.command.endsWith('command -v age >/dev/null 2>&1') ? 'probe' : call.command), ['probe', 'install', 'probe', 'bash -s']);
  const install = userAgeInstallScript();
  assert.match(install, /7df45a6cc87d4da11cc03a539a7470c15b1041ab2b396af088fe9990f7c79d50 {2}\$tmp\/age\.tgz" \| sha256sum -c -/);
  assert.match(install, /age\/releases\/download\/v1\.2\.1\/age-v1\.2\.1-linux-amd64\.tar\.gz/);
});

test('no age and the no-sudo install fails: nothing runs', async () => {
  const { ctx, config } = setup();
  const { calls, deps } = noSudoRunner(false);
  await assert.rejects(runCommand(ctx, config(), { command: 'staff-bootstrap', args: ['username=thay name=Thay'], execute: true }, deps),
    /STACK_RUN_COMMAND_NO_AGE: age is not on the server and could not be installed: cannot install age without sudo into \$HOME\/\.local\/share\/starci\/bin: the age archive does not match/);
  assert.equal(calls.filter((call) => call.command === 'bash -s' && call.input !== userAgeInstallScript()).length, 0, 'the command script was never sent');
});

test('a failing or malformed answer is refused, and a withheld output is said', async () => {
  const { ctx, config } = setup();
  const options = { command: 'staff-bootstrap', args: ['username=thay name=Thay'], execute: true };
  await assert.rejects(runCommand(ctx, config(), options, fakeRunner({ status: 3, stderr: 'refused: STAFF_BOOTSTRAP_REFUSED\nthe command exited 1: its password was dropped, nothing is returned\n' }).deps),
    /STACK_RUN_COMMAND: staff-bootstrap did not complete \(exit 3\): refused: STAFF_BOOTSTRAP_REFUSED/);
  await assert.rejects(runCommand(ctx, config(), options, fakeRunner({ status: 0, stdout: 'plain text\n' }).deps), /STACK_RUN_COMMAND_OUTPUT: the server returned no age armor/);
  const withheld = await runCommand(ctx, config(), options, fakeRunner({ status: 0, stdout: `${ARMOR}\n${WITHHELD_MARK}\n` }).deps);
  assert.equal(withheld.data?.withheld, true);
  assert.match(withheld.lines.join('\n'), /carried the password and is withheld/);
  assert.throws(() => readAnswer(`${ARMOR}\nsomething else\n`), /unknown shape/);
});

test('the CLI takes --command and --arg for run-command only; a dry run through it prints the plan', async () => {
  const { root } = setup();
  let out = '';
  let err = '';
  const io = { cwd: root, env: {}, stdout: (text: string) => { out += text; }, stderr: (text: string) => { err += text; } };
  assert.equal(await stackMain(['run-command', '--env', 'prod/control', '--command', 'staff-bootstrap', '--arg', 'username=thay', '--arg', 'name=Thầy Hiền', '--json'], io), 0, err);
  const printed = JSON.parse(out);
  assert.deepEqual([printed.command, printed.ran, printed.argv.slice(3)], ['staff-bootstrap', false, ['--username', 'thay', '--name', 'Thầy Hiền']]);
  assert.equal(await stackMain(['deploy', '--env', 'prod/control', '--command', 'x'], io), 2);
  assert.match(err, /stack deploy takes no --command/);
  err = '';
  assert.equal(await stackMain(['run-command', '--env', 'prod/control', '--command', 'nope'], io), 2);
  assert.match(err, /STACK_RUN_COMMAND_UNDECLARED/);
});

// --- the script itself, run by a real bash against a fake kubectl and a fake age ----------------------------------------------------------------------

const bashFound = spawnSync('bash', ['-c', 'true']).status === 0;
const FAKE_KUBECTL = `#!/bin/bash
printf '%s\\n' "$*" >> "$LOG/argv.log"
case "$1" in
  get) [ -z "\${GET_FAIL:-}" ] || exit 1; exit 0 ;;
  exec)
    cat > "$LOG/exec.stdin"
    if [ -n "\${LEAK:-}" ]; then echo "your password is $(cat "$LOG/exec.stdin")"; else echo "created admin thay (id-1)"; echo "warning: something" >&2; fi
    exit "\${EXEC_STATUS:-0}" ;;
esac
exit 0
`;
const FAKE_AGE = `#!/bin/bash
printf '%s\\n' "$*" >> "$LOG/age.argv"
input=$(cat)
[ "$input" = probe ] || printf '%s' "$input" > "$LOG/age.stdin"
[ -z "\${AGE_FAIL:-}" ] || exit 1
printf -- '-----BEGIN AGE ENCRYPTED FILE-----\\nYWdlLWVuY3J5cHRpb24ub3JnL3YxCi0+IFgyNTUxOSBmYWtl\\n-----END AGE ENCRYPTED FILE-----\\n'
`;

function realRun(extra: Record<string, string> = {}, ageOnBin = true) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-run-command-sh-'));
  roots.push(dir);
  const bin = path.join(dir, 'bin');
  const log = path.join(dir, 'log');
  for (const folder of [bin, log]) fs.mkdirSync(folder);
  fs.writeFileSync(path.join(bin, 'kubectl'), FAKE_KUBECTL, { mode: 0o755 });
  if (ageOnBin) fs.writeFileSync(path.join(bin, 'age'), FAKE_AGE, { mode: 0o755 });
  const { config } = setup();
  const k3s = config().k3s!;
  const script = runCommandScript(k3s, commandArgv('staff-bootstrap', k3s.commands, { username: 'thay', name: 'Thầy Hiền' }));
  const ran = spawnSync('bash', ['-s'], { input: script, encoding: 'utf8', env: { ...process.env, PATH: `${bin.replaceAll('\\', '/')}${path.delimiter}${process.env.PATH}`, LOG: log.replaceAll('\\', '/'), ...extra } });
  const read = (name: string): string | null => (fs.existsSync(path.join(log, name)) ? fs.readFileSync(path.join(log, name), 'utf8') : null);
  return { ran, argv: read('argv.log') ?? '', stdin: read('exec.stdin'), encrypted: read('age.stdin'), ageArgv: read('age.argv') ?? '' };
}

test('the script: the password is made there, goes on the command\'s stdin and to age only, and is in no argument and no output', { skip: !bashFound }, () => {
  const { ran, argv, stdin, encrypted, ageArgv } = realRun();
  assert.equal(ran.status, 0, ran.stderr);
  const password = stdin ?? '';
  assert.match(password, /^[A-Za-z0-9]{32}$/u);
  assert.match(password, /[A-Z]/u);
  assert.match(password, /[a-z]/u);
  assert.match(password, /[0-9]/u);
  assert.equal(encrypted, password, 'age encrypts exactly the password the command received');
  assert.match(ageArgv, new RegExp(`^-a -r ${OWNER} -r ${CI}$`, 'mu'));
  assert.match(argv, /exec -i --namespace control deployment\/control-license -c license -- node be\/dist\/apps\/license\/src\/staff-cli\.js staff:bootstrap --username thay --name Thầy Hiền/);
  for (const text of [argv, ageArgv, ran.stdout, ran.stderr]) assert.equal(text.includes(password), false, 'the password is in no argument and no output');
  const answer = readAnswer(ran.stdout);
  assert.deepEqual(answer.output, ['created admin thay (id-1)', 'warning: something']);
  assert.equal(answer.withheld, false);
});

test('the script: two runs make two passwords', { skip: !bashFound }, () => {
  assert.notEqual(realRun().stdin, realRun().stdin);
});

test('the script: a command that prints the password has it masked and its output withheld; the armor still comes back', { skip: !bashFound }, () => {
  const { ran, stdin } = realRun({ LEAK: '1' });
  assert.equal(ran.status, 0, ran.stderr);
  assert.equal(ran.stdout.includes(stdin ?? '<none>'), false);
  assert.equal(readAnswer(ran.stdout).withheld, true);
});

test('the script: a failing command returns nothing to decrypt and prints no password', { skip: !bashFound }, () => {
  const { ran, stdin, encrypted } = realRun({ EXEC_STATUS: '1', LEAK: '1' });
  assert.equal(ran.status, 3);
  assert.equal(encrypted, null, 'nothing was encrypted');
  assert.equal(`${ran.stdout}${ran.stderr}`.includes(stdin ?? '<none>'), false);
  assert.match(ran.stderr, /the command exited 1: its password was dropped/);
  assert.match(ran.stderr, /withheld/);
});

test('the script: nothing runs when age cannot encrypt to the recipients or the Deployment is missing', { skip: !bashFound }, () => {
  const noAge = realRun({ AGE_FAIL: '1' });
  assert.notEqual(noAge.ran.status, 0);
  assert.match(noAge.ran.stderr, /age cannot encrypt to the declared recipients: nothing was run/);
  assert.equal(noAge.stdin, null);
  const noTarget = realRun({ GET_FAIL: '1' });
  assert.notEqual(noTarget.ran.status, 0);
  assert.match(noTarget.ran.stderr, /deployment control-license is not in namespace control: nothing was run/);
  assert.equal(noTarget.stdin, null);
});

// --- the no-sudo install, run by a real bash where sudo always asks for a password ---------------------------------------------------------------------

const FAKE_SUDO = `#!/bin/bash
printf '%s\\n' "$*" >> "$LOG/sudo.log"
echo "sudo: a password is required" >&2
exit 1
`;
const FAKE_CURL = `#!/bin/bash
out=''
while [ $# -gt 0 ]; do case "$1" in -o) out=$2; shift 2 ;; *) printf '%s\\n' "$1" >> "$LOG/curl.log"; shift ;; esac; done
cp "$TARBALL" "$out"
`;

/** A HOME, a fake sudo and curl, and a tarball of a fake age release; runs the no-sudo install with the tarball's (or a wrong) sha256. */
function userInstall(sha: 'right' | 'wrong') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-age-user-'));
  roots.push(dir);
  const slash = (file: string): string => file.replaceAll('\\', '/');
  const [bin, log, home, pack] = ['bin', 'log', 'home', 'pack'].map((name) => path.join(dir, name)) as [string, string, string, string];
  for (const folder of [bin, log, home, path.join(pack, 'age')]) fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(bin, 'sudo'), FAKE_SUDO, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'curl'), FAKE_CURL, { mode: 0o755 });
  for (const tool of ['age', 'age-keygen']) fs.writeFileSync(path.join(pack, 'age', tool), `#!/bin/bash\necho fake ${tool}\n`, { mode: 0o755 });
  const packed = spawnSync('bash', ['-c', 'tar -czf ../age.tgz age'], { cwd: pack, encoding: 'utf8' });
  assert.equal(packed.status, 0, packed.stderr);
  const tarball = path.join(dir, 'age.tgz');
  const digest = sha === 'right' ? crypto.createHash('sha256').update(fs.readFileSync(tarball)).digest('hex') : '0'.repeat(64);
  const ran = spawnSync('bash', ['-s'], {
    input: userAgeInstallScript('https://example.invalid/age.tgz', digest), encoding: 'utf8',
    env: { ...process.env, PATH: `${slash(bin)}${path.delimiter}${process.env.PATH}`, HOME: slash(home), LOG: slash(log), TARBALL: slash(tarball) },
  });
  const installed = path.join(home, '.local', 'share', 'starci', 'bin');
  return { ran, installed, sudo: fs.existsSync(path.join(log, 'sudo.log')) ? fs.readFileSync(path.join(log, 'sudo.log'), 'utf8') : '' };
}

test('the no-sudo install: with sudo asking for a password, the verified release lands in $HOME/.local/share/starci/bin and sudo is never called', { skip: !bashFound }, () => {
  const { ran, installed, sudo } = userInstall('right');
  assert.equal(ran.status, 0, ran.stderr);
  for (const tool of ['age', 'age-keygen']) assert.ok(fs.existsSync(path.join(installed, tool)), `${tool} installed`);
  assert.equal(sudo, '', 'sudo was never called');
});

test('the no-sudo install: an archive that does not match the pinned sha256 installs nothing', { skip: !bashFound }, () => {
  const { ran, installed, sudo } = userInstall('wrong');
  assert.notEqual(ran.status, 0);
  assert.match(ran.stderr, /does not match its pinned sha256: nothing was installed/);
  assert.equal(fs.existsSync(path.join(installed, 'age')), false);
  assert.equal(sudo, '');
});

const ageOnPath = bashFound && spawnSync('bash', ['-c', 'command -v age'], { encoding: 'utf8' }).status === 0;
test('the script: an age only in the user\'s own folder (not on PATH) encrypts the password', { skip: !bashFound || ageOnPath }, () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-run-command-home-'));
  roots.push(home);
  const userBin = path.join(home, '.local', 'share', 'starci', 'bin');
  fs.mkdirSync(userBin, { recursive: true });
  fs.writeFileSync(path.join(userBin, 'age'), FAKE_AGE, { mode: 0o755 });
  const { ran, stdin, encrypted } = realRun({ HOME: home.replaceAll('\\', '/') }, false);
  assert.equal(ran.status, 0, ran.stderr);
  assert.equal(encrypted, stdin, 'the user-owned age encrypted the password the command received');
});

// --- a command that reads no password -------------------------------------------------------------------------------------------------------------

const noPassword = (text: string): string => text.replace('            stdin: generated-password\n', '').replace(`            recipients: [${OWNER}, ${CI}]\n`, '');

test('a command may declare neither stdin nor recipients; one without the other is refused in words', () => {
  assert.equal(problems(noPassword), '');
  const { config } = setup(noPassword);
  assert.equal(config().k3s?.commands['staff-bootstrap']?.stdin, null);
  assert.deepEqual(config().k3s?.commands['staff-bootstrap']?.recipients, []);
  assert.match(problems((text) => text.replace('            stdin: generated-password\n', '')), /staff-bootstrap\.stdin: recipients are named only for a password: declare `stdin: generated-password` with them, or drop `recipients`/);
  assert.match(problems((text) => text.replace(`            recipients: [${OWNER}, ${CI}]\n`, '')), /staff-bootstrap\.recipients: must list 1 to 16 distinct age public keys.*a command that reads no password declares neither/);
});

test('without a password nothing is made, encrypted or installed, and the dry run and the run say so', async () => {
  const { ctx, config } = setup(noPassword);
  const options = { command: 'staff-bootstrap', args: ['username=thay name=Thay'] };
  const dry = await runCommand(ctx, config(), options, fakeRunner().deps);
  assert.match(dry.lines.join('\n'), /no password: the command declares none, so nothing is generated, stored or sent/);
  assert.doesNotMatch(dry.lines.join('\n'), /encrypted with age/);
  const { calls, deps } = fakeRunner({ status: 0, stdout: `${OUTPUT_MARK}\nresumed 2 jobs\n` });
  const result = await runCommand(ctx, config(), { ...options, execute: true }, deps);
  assert.deepEqual(calls.map((call) => call.command), ['bash -s']);
  const script = calls[0]!.input as string;
  assert.doesNotMatch(script, /\bage\b|urandom|recipients|exec -i/);
  assert.deepEqual(result.data?.output, ['resumed 2 jobs']);
  assert.equal(result.data?.ciphertext, null);
  assert.match(result.lines.join('\n'), /no password: the command declares none, so nothing is generated, stored or sent/);
});

test('the script without a password: the command runs with an empty stdin, and a failure says its exit code', { skip: !bashFound }, () => {
  const run = (extra: Record<string, string> = {}) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-run-command-np-'));
    roots.push(dir);
    const bin = path.join(dir, 'bin');
    const log = path.join(dir, 'log');
    for (const folder of [bin, log]) fs.mkdirSync(folder);
    fs.writeFileSync(path.join(bin, 'kubectl'), FAKE_KUBECTL, { mode: 0o755 });
    const k3s = setup(noPassword).config().k3s!;
    const script = runCommandScript(k3s, commandArgv('staff-bootstrap', k3s.commands, { username: 'thay', name: 'Thay' }));
    const ran = spawnSync('bash', ['-s'], { input: script, encoding: 'utf8', env: { ...process.env, PATH: `${bin.replaceAll('\\', '/')}${path.delimiter}${process.env.PATH}`, LOG: log.replaceAll('\\', '/'), ...extra } });
    return { ran, stdin: fs.readFileSync(path.join(log, 'exec.stdin'), 'utf8') };
  };
  const ok = run();
  assert.equal(ok.ran.status, 0, ok.ran.stderr);
  assert.equal(ok.stdin, '');
  assert.deepEqual(readOutput(ok.ran.stdout), ['created admin thay (id-1)', 'warning: something']);
  const failed = run({ EXEC_STATUS: '1' });
  assert.equal(failed.ran.status, 3);
  assert.match(failed.ran.stderr, /the command exited 1/);
});
