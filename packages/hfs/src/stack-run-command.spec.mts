// A declared one-shot command runs in a k3s workload with a password made on the server on its stdin, and the password comes back only encrypted with
// age (stack/run-command.mts). Three layers are proved: the declaration (`deploy.k3s.commands`, judged by R294's normalizeDeploy), the verb against a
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
import { OUTPUT_MARK, WITHHELD_MARK, commandArgv, parseArgs, readAnswer, runCommand, runCommandScript } from '../stack/run-command.mjs';
import type { Runner } from '../stack/remote.mjs';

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
const DECLARATION = `schema: starci/application-stacks@1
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

test('R294 admits a declared command and normalises it; a broken declaration is a finding at its field', () => {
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
  assert.deepEqual(calls.map((call) => call.command), ['command -v age >/dev/null 2>&1', 'bash -s']);
  const script = calls[1]!.input as string;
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

function realRun(extra: Record<string, string> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-run-command-sh-'));
  roots.push(dir);
  const bin = path.join(dir, 'bin');
  const log = path.join(dir, 'log');
  for (const folder of [bin, log]) fs.mkdirSync(folder);
  fs.writeFileSync(path.join(bin, 'kubectl'), FAKE_KUBECTL, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'age'), FAKE_AGE, { mode: 0o755 });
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
