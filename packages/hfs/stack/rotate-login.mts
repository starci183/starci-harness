// rotate-login.mts - `starci app stack rotate-login`: rotates the password of one database login of a k3s environment so that no person and no agent ever sees it.
//   starci app stack rotate-login --env <env>/<stack> --role <role> --secret <name> --keys <KEY1,KEY2> --db-service <statefulset> [--superuser postgres] [--rename] [--skip-restart] [--execute]
// One remote shell script does everything that touches the new password, and it never leaves that shell:
//   1. every named Secret key is read, its URL is rewritten with the new login (scheme, host, path and query kept) into a patch held in a shell variable;
//   2. the password is generated ON THE SERVER (`openssl rand -hex 32`, else /dev/urandom): 64 hex characters, so no quoting is ever needed;
//   3. `ALTER ROLE <role> PASSWORD ...` runs as the superuser over the pod's local socket through `kubectl exec -i ... psql`, the statement fed on stdin by
//      the shell builtin printf (never an argument, so never in `ps`); the session first switches statement logging off;
//   4. the one patch of the Secret is applied (all keys at once) from stdin.
// The script prints only names. What travels back over SSH, into a CI log or a result line is: the role, the Secret, the key names, the workload names. A
// remote stderr line is shown only after URL credentials and 64-hex runs are masked. Nothing is written to disk. The Secrets live only in the cluster.
// Then the workloads of the namespace that read the Secret (an env secretKeyRef, an envFrom secretRef or a secret volume; never the database's own
// StatefulSet) get `kubectl rollout restart`, so they connect with the new password; --skip-restart leaves that to the operator.
// Order is the safe one: nothing is changed until every key was read and rewritten; the role changes second and the Secret straight after, with
// retries. A Secret that could not be patched leaves the role with a password nobody holds: the message says so and a second run makes a new one.
import type { DeployConfig } from './config.mjs';
import type { StackContext } from './context.mjs';
import { failure, refusal } from './errors.mjs';
import { json, k3sOf, objectOf, prefixOf, reachable, said } from './k3s.mjs';
import type { K3sDeploy } from './k3s.mjs';
import { shellQuote, withRunner } from './remote.mjs';
import type { ActionResult, Runner, RunnerDeps, SshOptions } from './remote.mjs';

/** The options of `stack rotate-login` (the CLI's OPTIONS entry). */
export interface RotateLoginOptions extends SshOptions {
  role?: string | undefined;
  secret?: string | undefined;
  keys?: string[] | undefined;
  dbService?: string | undefined;
  superuser?: string | undefined;
  /** The Secret's URLs may log in as another role than --role: they are rewritten to --role (a renamed login). */
  rename?: boolean | undefined;
  skipRestart?: boolean | undefined;
  execute?: boolean | undefined;
}

const ROLE = /^[a-z_][a-z0-9_]{0,62}$/u;
const SECRET_NAME = /^[a-z0-9][a-z0-9.-]{0,252}$/u;
const KEY_NAME = /^[A-Za-z0-9._-]{1,253}$/u;
const WORKLOAD = /^[a-z0-9][a-z0-9.-]*$/u;

/** A remote line with URL credentials and any 64-hex run (the shape of the generated password) masked, so no output can carry one. */
const clean = (text: string): string => text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/giu, '$1***:***@').replace(/[0-9a-f]{64}/giu, '***');

interface Checked { role: string; secret: string; keys: string[]; db: string; superuser: string }

function check(options: RotateLoginOptions): Checked {
  const { role, secret, keys, dbService: db } = options;
  const superuser = options.superuser ?? 'postgres';
  if (role === undefined || !ROLE.test(role)) throw refusal('STACK_USAGE', 'stack rotate-login takes --role <login> (lowercase letters, digits and _, starting with a letter or _)');
  if (secret === undefined || !SECRET_NAME.test(secret)) throw refusal('STACK_USAGE', 'stack rotate-login takes --secret <name>: the Kubernetes Secret that holds the login URLs');
  if (keys === undefined || keys.length === 0 || keys.some((key) => !KEY_NAME.test(key)) || new Set(keys).size !== keys.length) throw refusal('STACK_USAGE', 'stack rotate-login takes --keys <KEY1,KEY2>: the distinct keys of the Secret whose URL logs in as the role');
  if (db === undefined || !WORKLOAD.test(db)) throw refusal('STACK_USAGE', 'stack rotate-login takes --db-service <name>: the StatefulSet of the database in the namespace');
  if (!ROLE.test(superuser)) throw refusal('STACK_USAGE', '--superuser must be a role name');
  return { role, secret, keys, db, superuser };
}

/**
 * The script run by `bash -s` on the server. It holds names only: the password is made inside it and is never echoed, never an argument and never
 * a file. Exported for the spec, which also runs it against a fake kubectl.
 */
export function rotateScript(k3s: K3sDeploy['k3s'], input: Checked & { rename: boolean }): string {
  const tool = prefixOf(k3s);
  const fail = (message: string): string => `{ echo ${shellQuote(message)} >&2; exit 1; }`;
  return [
    'set -euo pipefail', 'umask 077',
    `k() { ${tool}kubectl "$@"; }`,
    `ns=${shellQuote(k3s.namespace)}`, `db=${shellQuote(input.db)}`, `secret=${shellQuote(input.secret)}`, `role=${shellQuote(input.role)}`, `admin=${shellQuote(input.superuser)}`, `rename=${input.rename ? 1 : 0}`,
    `keys=(${input.keys.map(shellQuote).join(' ')})`,
    // 1. the new password, made here: 64 hex characters.
    'pw=$(openssl rand -hex 32 2>/dev/null || { head -c 32 /dev/urandom | od -An -tx1 | tr -d " \\n"; })',
    `[[ "$pw" =~ ^[0-9a-f]{64}$ ]] || ${fail('could not make a password on the server')}`,
    // 2. read every key and build the one patch; nothing has changed yet.
    `patch='{"data":{'; sep=''`,
    'for key in "${keys[@]}"; do',
    '  b64=$(k get secret "$secret" --namespace "$ns" -o "go-template={{index .data \\"$key\\"}}" 2>/dev/null) || b64=""',
    `  { [ -n "$b64" ] && [ "$b64" != '<no value>' ]; } || { echo "secret $secret has no key $key" >&2; exit 1; }`,
    `  url=$(printf '%s' "$b64" | base64 -d) || { echo "key $key of secret $secret is not base64" >&2; exit 1; }`,
    '  case "$url" in *://*) ;; *) echo "key $key of secret $secret holds no URL" >&2; exit 1 ;; esac',
    '  rest=${url#*://}; authority=${rest%%[/?#]*}; suffix=${rest:${#authority}}',
    '  case "$authority" in *@*) ;; *) echo "key $key of secret $secret has no login in its URL" >&2; exit 1 ;; esac',
    '  userinfo=${authority%@*}; hostpart=${authority##*@}; olduser=${userinfo%%:*}',
    '  if [ "$olduser" != "$role" ] && [ "$rename" != 1 ]; then echo "key $key of secret $secret logs in as another role than $role: add --rename to rewrite it" >&2; exit 1; fi',
    '  new="${url%%://*}://$role:$pw@$hostpart$suffix"',
    `  enc=$(printf '%s' "$new" | base64 | tr -d '\\n')`,
    '  patch="$patch$sep\\"$key\\":\\"$enc\\""; sep=,',
    'done',
    `patch="$patch}}"`,
    // 3. the role, as the superuser over the pod's local socket; the statement goes on stdin from a builtin, and statement logging is off for the session.
    `err=$(printf "SET log_statement = 'none';\\nSET log_min_error_statement = 'panic';\\nALTER ROLE \\"%s\\" PASSWORD '%s';\\n" "$role" "$pw" | k exec -i --namespace "$ns" "statefulset/$db" -- psql -X -q -v ON_ERROR_STOP=1 -U "$admin" -d postgres 2>&1 >/dev/null) || {`,
    '  err=${err//"$pw"/***}',
    `  printf '%s\\n' "$err" | grep -E '^(ERROR|FATAL|psql: error)' | head -n 3 >&2 || true`,
    '  echo "ALTER ROLE $role failed: nothing was changed" >&2; exit 1; }',
    // 4. the Secret, all keys in one patch, with retries.
    'done_patch=0',
    'for attempt in 1 2 3; do',
    `  if printf '%s' "$patch" | k patch secret "$secret" --namespace "$ns" --type merge --patch-file /dev/stdin >/dev/null 2>&1; then done_patch=1; break; fi`,
    '  sleep 2',
    'done',
    `[ "$done_patch" = 1 ] || ${fail('the role has its new password but secret could not be patched: run rotate-login again for a new one')}`,
    'echo "rotated role=$role secret=$secret"',
  ].join('\n');
}

/** The Deployments and StatefulSets of the namespace whose pod template reads the Secret (env secretKeyRef, envFrom secretRef, secret volume). */
function readers(run: Runner, k3s: K3sDeploy['k3s'], secret: string, except: string): Array<{ kind: string; name: string }> {
  const got = run(`${prefixOf(k3s)}kubectl get deployments,statefulsets --namespace ${shellQuote(k3s.namespace)} -o json`);
  const items = Array.isArray(objectOf(json(got.stdout)).items) ? objectOf(json(got.stdout)).items as Array<Record<string, any>> : [];
  const found: Array<{ kind: string; name: string }> = [];
  for (const item of items) {
    const name = String(item.metadata?.name ?? '');
    const kind = String(item.kind ?? '').toLowerCase();
    if (name === except || !WORKLOAD.test(name) || (kind !== 'deployment' && kind !== 'statefulset')) continue;
    const pod = objectOf(objectOf(item.spec?.template).spec);
    const containers = [...(Array.isArray(pod.containers) ? pod.containers : []), ...(Array.isArray(pod.initContainers) ? pod.initContainers : [])] as Array<Record<string, any>>;
    const reads = containers.some((container) => (Array.isArray(container.env) ? container.env : []).some((entry: Record<string, any>) => entry.valueFrom?.secretKeyRef?.name === secret)
      || (Array.isArray(container.envFrom) ? container.envFrom : []).some((entry: Record<string, any>) => entry.secretRef?.name === secret))
      || (Array.isArray(pod.volumes) ? pod.volumes : []).some((volume: Record<string, any>) => volume.secret?.secretName === secret);
    if (reads) found.push({ kind, name });
  }
  return found;
}

/** `stack rotate-login`: dry run unless --execute. See the head of this file. */
export async function rotateLogin(ctx: StackContext, config: DeployConfig, options: RotateLoginOptions = {}, deps: RunnerDeps = {}): Promise<ActionResult> {
  const k3s = reachable(k3sOf(config), 'rotate-login');
  const input = check(options);
  const names = { role: input.role, secret: input.secret, keys: input.keys, db: input.db, namespace: k3s.k3s.namespace };
  const plan = [
    `rotate-login: role ${input.role} of ${input.db} in ${k3s.k3s.namespace}: a new password is made on the server and set with ALTER ROLE as ${input.superuser} over the local socket`,
    `rotate-login: secret ${input.secret}, keys ${input.keys.join(', ')}: the URL of each key is rewritten with the new login${options.rename === true ? ' (the login name becomes the role)' : ''}`,
    options.skipRestart === true ? 'rotate-login: the workloads that read the secret are not restarted (--skip-restart): restart them yourself' : `rotate-login: every Deployment and StatefulSet of the namespace that reads ${input.secret} is restarted (not ${input.db})`,
    'rotate-login: the password never leaves the server: it is not printed, not returned and not written to a file',
  ];
  if (options.execute !== true) return { ok: true, lines: [...plan.map((line) => `dry run: would ${line}`), 'dry run: nothing was changed; add --execute'], data: { ...names, rotated: false } };
  return withRunner(ctx, config, options, deps, (run, notes): ActionResult => {
    const made = run('bash -s', { input: rotateScript(k3s.k3s, { ...input, rename: options.rename === true }) });
    if (made.status !== 0) {
      const lines = clean(`${made.stderr}\n${made.stdout}`).split(/\r?\n/u).map((line) => line.trim()).filter(Boolean).slice(-4);
      throw failure('STACK_ROTATE_LOGIN', `rotating the login ${input.role} failed: ${lines.join(' | ').slice(0, 400)}`);
    }
    const lines = [...notes, `rotated: role ${input.role}, secret ${input.secret}, keys ${input.keys.join(', ')}`];
    if (options.skipRestart === true) return { ok: true, lines: [...lines, 'not restarted (--skip-restart): restart the workloads that read the secret'], data: { ...names, rotated: true, restarted: [] } };
    const tool = prefixOf(k3s.k3s);
    const ns = shellQuote(k3s.k3s.namespace);
    const restarted: string[] = [];
    const failed: string[] = [];
    for (const { kind, name } of readers(run, k3s.k3s, input.secret, input.db)) {
      const target = `${kind}/${name}`;
      const roll = run(`${tool}kubectl rollout restart ${shellQuote(target)} --namespace ${ns}`);
      const wait = roll.status === 0 ? run(`${tool}kubectl rollout status ${shellQuote(target)} --namespace ${ns} --timeout 300s`) : roll;
      (wait.status === 0 ? restarted : failed).push(name);
      if (wait.status !== 0) lines.push(`FAIL  restart ${target}: ${clean(said(wait))}`);
    }
    lines.push(restarted.length === 0 && failed.length === 0 ? `no workload of ${k3s.k3s.namespace} reads ${input.secret}` : `restarted: ${restarted.join(', ') || 'none'}`);
    if (failed.length > 0) lines.push(`the password is rotated but ${failed.join(', ')} did not restart: restart them by hand`);
    return { ok: failed.length === 0, lines, data: { ...names, rotated: true, restarted, failed } };
  });
}
