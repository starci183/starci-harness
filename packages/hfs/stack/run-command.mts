// run-command.mts - `starci app stack run-command`: runs one command an app declares (`deploy.k3s.commands.<name>`) inside a workload of a k3s environment,
// with a password made on the server on its stdin, and returns that password only encrypted with age to the recipients the declaration names.
// A command that declares no `stdin` (and so no recipients) reads no password: nothing is made, encrypted or installed, and it runs with an empty stdin.
//   starci app stack run-command --env <env>/<stack> --command <name> [--arg <key>=<value> ...] [--execute]
// The argv is fixed in the repository; the caller gives only the declared arguments, each checked against its kind (token or text) and passed as
// `--<key> <value>`, two separate argv entries of `kubectl exec -i ... -- <argv>` (never a shell string the server re-parses). One `--arg` may hold several
// pairs (`--arg "username=thay name=Thay Hien"`): a word `key=...` starts a pair and the words after it, until the next one, continue its value.
// One remote `bash -s` script does everything that touches the password, and it never leaves that shell in clear:
//   1. before anything runs: age must be on the server and encrypt to every recipient, and the Deployment must exist; age runs as the deploy user, never
//      root: one already on PATH, else the pinned static release the verb installs without sudo into the user's own folder (age-install.mts installAgeForUser);
//   2. the password is made ON THE SERVER from /dev/urandom: 32 letters and digits with an upper case letter, a lower case one and a digit;
//   3. it goes to the command on stdin from the shell builtin printf (never an argument, an environment variable of the pod, or a file);
//   4. the command's output (stdout and stderr) is searched for the password: a hit is replaced by *** and the output is withheld;
//   5. only when the command exited 0 the password is encrypted with `age -a -r <recipient>...` and the ASCII armor is printed; the variable is cleared.
// What travels back over SSH, into a CI log or a result line is: the armor, the command's own output (withheld when it carried the password), names.
// A command that fails leaves nothing to decrypt: its password is dropped and the exit code and output are reported.
import type { DeployConfig, K3sCommand } from './config.mjs';
import type { StackContext } from './context.mjs';
import { failure, refusal } from './errors.mjs';
import { k3sOf, prefixOf, reachable } from './k3s.mjs';
import type { K3sDeploy } from './k3s.mjs';
import { USER_AGE_PATH, installAgeForUser } from './age-install.mjs';
import { shellQuote, withRunner } from './remote.mjs';
import type { ActionResult, RunnerDeps, SshOptions } from './remote.mjs';

/** The options of `stack run-command` (the CLI's OPTIONS entry). */
export interface RunCommandOptions extends SshOptions {
  command?: string | undefined;
  /** The `--arg` values as given: each holds one or more `key=value` pairs. */
  args?: string[] | undefined;
  execute?: boolean | undefined;
}

/** A `token` argument: a username or an id. It never starts with `-`, so the command never reads it as a flag. */
export const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u;
/** A `text` argument: a display name. Letters (any script), marks, digits, single spaces and . _ -; it starts with a letter or digit; at most 80 characters. */
export const TEXT = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}._-]*(?: [\p{L}\p{M}\p{N}._-]+)*$/u;
const TEXT_MAX = 80;
const KEY = /^([a-z][a-z0-9-]{0,31})=(.*)$/su;

/** The lines that frame the server's answer: the armor comes first, then the command's output. */
export const OUTPUT_MARK = '-----STARCI COMMAND OUTPUT-----';
export const WITHHELD_MARK = '-----STARCI COMMAND OUTPUT WITHHELD-----';
const ARMOR = /^-----BEGIN AGE ENCRYPTED FILE-----\n[A-Za-z0-9+/=\n]+\n-----END AGE ENCRYPTED FILE-----$/u;
const ARMOR_END = '-----END AGE ENCRYPTED FILE-----';

/** What a command without a password says, in the dry run and after a run. */
export const NO_PASSWORD = 'no password: the command declares none, so nothing is generated, stored or sent';

/** The argument pairs of the `--arg` values: `key=value` words start a pair, other words continue its value with one space. */
export function parseArgs(values: readonly string[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  let current: string | null = null;
  for (const word of values.join(' ').split(/\s+/u).filter(Boolean)) {
    const pair = KEY.exec(word);
    if (pair) {
      const key = pair[1] as string;
      if (Object.hasOwn(out, key)) throw refusal('STACK_USAGE', `--arg gives ${key} twice`);
      out[key] = pair[2] as string;
      current = key;
    } else if (current === null) {
      throw refusal('STACK_USAGE', '--arg takes <key>=<value> pairs: the first word must be <key>=');
    } else {
      out[current] = `${out[current]} ${word}`;
    }
  }
  return out;
}

/** The declared command and the argv it runs: the fixed argv, then `--<key> <value>` for each declared argument in its declared order. */
export function commandArgv(name: string | undefined, declared: Record<string, K3sCommand>, given: Record<string, string>): { command: K3sCommand; argv: string[] } {
  if (name === undefined || name === '') throw refusal('STACK_USAGE', 'stack run-command takes --command <name>: one of deploy.k3s.commands');
  if (!Object.hasOwn(declared, name)) {
    const names = Object.keys(declared);
    throw refusal('STACK_RUN_COMMAND_UNDECLARED', `${name} is not a command of deploy.k3s.commands (${names.length ? `declared: ${names.join(', ')}` : 'none is declared'}): only a declared command runs`);
  }
  const command = declared[name] as K3sCommand;
  const extra = Object.keys(given).filter((key) => !Object.hasOwn(command.args, key));
  if (extra.length) throw refusal('STACK_RUN_COMMAND_ARG', `${name} takes no ${extra.join(', ')}: its arguments are ${Object.keys(command.args).join(', ') || 'none'}`);
  const argv = [...command.argv];
  for (const [key, kind] of Object.entries(command.args)) {
    const value = given[key];
    if (value === undefined) throw refusal('STACK_RUN_COMMAND_ARG', `${name} needs --arg ${key}=<${kind}>`);
    const ok = kind === 'token' ? TOKEN.test(value) : TEXT.test(value) && [...value].length <= TEXT_MAX;
    if (!ok) throw refusal('STACK_RUN_COMMAND_ARG', kind === 'token'
      ? `${key} must match ${TOKEN} (letters, digits, . _ -, starting with a letter or digit, at most 64)`
      : `${key} must be letters, marks, digits, single spaces and . _ - (starting with a letter or digit, at most ${TEXT_MAX})`);
    argv.push(`--${key}`, value);
  }
  return { command, argv };
}

/**
 * The script run by `bash -s` on the server. It holds names, the fixed argv and the checked arguments only: the password is made inside it and leaves it
 * only age-encrypted. Exported for the spec, which runs it against a fake kubectl and a fake age.
 */
export function runCommandScript(k3s: K3sDeploy['k3s'], input: { command: K3sCommand; argv: string[] }): string {
  const tool = prefixOf(k3s);
  const fail = (message: string): string => `{ echo ${shellQuote(message)} >&2; exit 1; }`;
  const { command } = input;
  const head = [
    'set -euo pipefail', 'umask 077',
    ...(command.stdin === null ? [] : [USER_AGE_PATH]),
    `k() { ${tool}kubectl "$@"; }`,
    `ns=${shellQuote(k3s.namespace)}`, `target=${shellQuote(`deployment/${command.deployment}`)}`,
    `container=(${command.container ? `-c ${shellQuote(command.container)}` : ''})`,
    `cmd=(${input.argv.map(shellQuote).join(' ')})`,
  ];
  const present = `k get "$target" --namespace "$ns" >/dev/null 2>&1 || ${fail(`deployment ${command.deployment} is not in namespace ${k3s.namespace}: nothing was run`)}`;
  // Without a password: the command alone, its stdin empty (this script itself arrives on bash's stdin).
  if (command.stdin === null) {
    return [
      ...head,
      present,
      'status=0',
      'out=$(k exec --namespace "$ns" "$target" ${container[@]+"${container[@]}"} -- "${cmd[@]}" 2>&1 </dev/null) || status=$?',
      'out=$(printf \'%s\\n\' "$out" | tail -n 40)',
      'if [ "$status" -ne 0 ]; then printf \'%s\\n\' "$out" >&2; echo "the command exited $status" >&2; exit 3; fi',
      `echo ${shellQuote(OUTPUT_MARK)}; printf '%s\\n' "$out"`,
    ].join('\n');
  }
  return [
    ...head,
    `recipients=(${command.recipients.map((recipient) => `-r ${shellQuote(recipient)}`).join(' ')})`,
    // 1. nothing runs unless the password can be returned encrypted and the workload is there.
    `command -v age >/dev/null 2>&1 || ${fail('age is not installed on the server: nothing was run')}`,
    `printf 'probe' | age -a "\${recipients[@]}" >/dev/null 2>&1 || ${fail('age cannot encrypt to the declared recipients: nothing was run')}`,
    present,
    // 2. the password, made here: 32 letters and digits with each class present.
    "pw=''",
    'for attempt in 1 2 3 4 5 6 7 8; do',
    "  raw=$(head -c 96 /dev/urandom | base64 | tr -d '\\n')",
    '  raw=${raw//[^A-Za-z0-9]/}',
    '  candidate=${raw:0:32}',
    '  if [ "${#candidate}" -eq 32 ] && [[ $candidate =~ [A-Z] && $candidate =~ [a-z] && $candidate =~ [0-9] ]]; then pw=$candidate; break; fi',
    'done',
    'unset raw candidate',
    `[ -n "$pw" ] || ${fail('could not make a password on the server: nothing was run')}`,
    // 3. the command, the password on stdin from a builtin; stdout and stderr together.
    'status=0',
    'out=$(printf \'%s\' "$pw" | k exec -i --namespace "$ns" "$target" ${container[@]+"${container[@]}"} -- "${cmd[@]}" 2>&1) || status=$?',
    // 4. the output never carries the password.
    'leak=0',
    'case "$out" in *"$pw"*) leak=1; out=${out//"$pw"/***} ;; esac',
    'out=$(printf \'%s\\n\' "$out" | tail -n 40)',
    'if [ "$status" -ne 0 ]; then',
    "  pw=''; unset pw",
    '  [ "$leak" = 1 ] && out="(the output carried the password and is withheld)"',
    '  printf \'%s\\n\' "$out" >&2',
    '  echo "the command exited $status: its password was dropped, nothing is returned" >&2',
    '  exit 3',
    'fi',
    // 5. the password, encrypted to the recipients; then the output.
    'armor=$(printf \'%s\' "$pw" | age -a "${recipients[@]}") || {',
    "  pw=''; unset pw",
    '  echo "the command succeeded but age could not encrypt its password: it is lost; reset it with the app\'s own procedure" >&2; exit 4; }',
    "pw=''; unset pw",
    'printf \'%s\\n\' "$armor"',
    `if [ "$leak" = 1 ]; then echo ${shellQuote(WITHHELD_MARK)}; else echo ${shellQuote(OUTPUT_MARK)}; printf '%s\\n' "$out"; fi`,
  ].join('\n');
}

/** The armor and the command's output of a successful script; anything else is refused with nothing of it shown. */
export function readAnswer(stdout: string): { armor: string; output: string[]; withheld: boolean } {
  const text = stdout.replaceAll('\r', '');
  const end = text.indexOf(ARMOR_END);
  const armor = end === -1 ? '' : text.slice(0, end + ARMOR_END.length).trim();
  if (!ARMOR.test(armor)) throw failure('STACK_RUN_COMMAND_OUTPUT', 'the server returned no age armor: none of its answer is shown');
  const rest = text.slice(end + ARMOR_END.length).replace(/^\n/u, '').split('\n');
  const mark = rest.shift() ?? '';
  if (mark === WITHHELD_MARK) return { armor, output: [], withheld: true };
  if (mark !== OUTPUT_MARK) throw failure('STACK_RUN_COMMAND_OUTPUT', 'the server answered in an unknown shape: none of it is shown');
  while (rest.length && rest[rest.length - 1] === '') rest.pop();
  return { armor, output: rest, withheld: false };
}

/** The output of a successful script of a command without a password; anything else is refused with nothing of it shown. */
export function readOutput(stdout: string): string[] {
  const lines = stdout.replaceAll('\r', '').split('\n');
  if (lines.shift() !== OUTPUT_MARK) throw failure('STACK_RUN_COMMAND_OUTPUT', 'the server answered in an unknown shape: none of it is shown');
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** `stack run-command`: dry run unless --execute. See the head of this file. */
export async function runCommand(ctx: StackContext, config: DeployConfig, options: RunCommandOptions = {}, deps: RunnerDeps = {}): Promise<ActionResult> {
  const k3s = reachable(k3sOf(config), 'run-command');
  const name = options.command;
  const { command, argv } = commandArgv(name, k3s.k3s.commands, parseArgs(options.args));
  const target = `deployment/${command.deployment}${command.container ? ` (container ${command.container})` : ''}`;
  const names = { command: name, deployment: command.deployment, container: command.container, namespace: k3s.k3s.namespace, argv, recipients: command.recipients };
  const password = command.stdin !== null;
  const plan = [
    `run-command: ${name} in ${target} of ${k3s.k3s.namespace}: kubectl exec ${password ? '-i ' : ''}-- ${argv.join(' ')}`,
    'run-command: a password of 32 letters and digits is made on the server and piped on the command\'s stdin; it is never an argument, an environment variable or a file',
    `run-command: only when the command exits 0, the password is printed encrypted with age (ASCII armor) to ${command.recipients.length} recipient${command.recipients.length === 1 ? '' : 's'}: ${command.recipients.join(', ')}`,
    'run-command: the command\'s output is shown unless it carries the password; nothing runs when age cannot encrypt to the recipients',
  ];
  if (!password) plan.splice(1, plan.length, `run-command: ${NO_PASSWORD}`);
  if (options.execute !== true) return { ok: true, lines: [...plan.map((line) => `dry run: would ${line}`), 'dry run: nothing was run; add --execute'], data: { ...names, ran: false } };
  return withRunner(ctx, config, options, deps, (run, notes): ActionResult => {
    const lines = [...notes];
    const problems: string[] = [];
    if (password) installAgeForUser(run, { note: (text: string) => { lines.push(text); }, bad: (text: string) => { problems.push(text); } });
    if (problems.length) throw failure('STACK_RUN_COMMAND_NO_AGE', `age is not on the server and could not be installed: ${problems.join('; ')}; nothing was run`);
    const made = run('bash -s', { input: runCommandScript(k3s.k3s, { command, argv }) });
    if (made.status !== 0) {
      const said = `${made.stderr}\n${made.stdout}`.replaceAll('\r', '').split('\n').map((line) => line.trim()).filter(Boolean).slice(-6);
      throw failure('STACK_RUN_COMMAND', `${name} did not complete (exit ${made.status}): ${said.join(' | ').slice(0, 600)}`);
    }
    if (!password) {
      const output = readOutput(made.stdout);
      lines.push(`ran: ${name} in ${target} of ${k3s.k3s.namespace}`, ...output.map((line) => `output: ${line}`), NO_PASSWORD);
      return { ok: true, lines, data: { ...names, ran: true, output, withheld: false, ciphertext: null } };
    }
    const answer = readAnswer(made.stdout);
    lines.push(`ran: ${name} in ${target} of ${k3s.k3s.namespace}`);
    if (answer.withheld) lines.push('the command\'s output carried the password and is withheld');
    else for (const line of answer.output) lines.push(`output: ${line}`);
    lines.push(`the password, encrypted with age to ${command.recipients.join(', ')} (decrypt with: age -d -i <identity file>):`, ...answer.armor.split('\n'));
    return { ok: true, lines, data: { ...names, ran: true, output: answer.output, withheld: answer.withheld, ciphertext: answer.armor } };
  });
}
