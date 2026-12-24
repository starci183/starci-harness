// preflight.mts - `starci app stack preflight`: what a k3s deploy needs, proved BEFORE a release builds anything (contexts/release/target/preflight.yaml).
//   starci app stack preflight --env <env>/<stack> [--tag v<version> | --sha <commit> | --image <service>=<ref>...] [--execute]
// A release tag run of ci.yml runs it first, and the images job waits for it; a manual deploy of k3s-deploy.yml runs it before `stack deploy`. It changes nothing on the
// cluster but one short probe pod per declared probe, and fails fast with a named reason:
//   tools    helm and kubectl answer on the server as the deploy user reaches them (through passwordless sudo when deploy.k3s.sudo says so, else with the kubeconfig
//            readable without sudo) and reach the cluster; with a command of deploy.k3s.commands that has a password, age is usable by the deploy user or installable without sudo (run-command);
//   render   the chart renders with the environment's value files and the generated values (`helm template` on the server, hooks included);
//   sealed   every key a Secret the deploy makes (deploy.k3s.secrets, the registry pull Secret) takes from its sealed member is there (the values stay in memory);
//   secrets  every Secret and key the rendered manifests reference (env secretKeyRef, envFrom secretRef, secret and projected volumes, imagePullSecrets; an optional
//            reference too, since a hook Job that reads it fails at the deploy) is rendered by the chart, made by the deploy, or present on the cluster. The cluster
//            is asked for key NAMES only, by a go-template that prints each Secret's name and the names of its keys: no value leaves the server;
//   seed     with deploy.k3s.seed, the CronJob and the StatefulSet the seed step runs in are rendered by the chart or on the cluster;
//   probes   each probe of deploy.k3s.preflight runs `wget` (url) or `nc -z` (tcp) in a short pod of the declared digest-pinned image, inside the cluster.
import { randomBytes } from 'node:crypto';
import type { DeployConfig, K3sProbe } from './config.mjs';
import type { StackContext } from './context.mjs';
import { failure } from './errors.mjs';
import { archive, checkSha, generatedValues, imageReferences, k3sOf, prefixOf, reachable, said } from './k3s.mjs';
import type { K3sDeploy, K3sOptions } from './k3s.mjs';
import { packBase64 } from './k3s-pack.mjs';
import { seedState } from './k3s-seed.mjs';
import { USER_AGE_PATH } from './age-install.mjs';
import { shellQuote, withRunner } from './remote.mjs';
import type { ActionResult, Runner, RunnerDeps } from './remote.mjs';
import { openMember, requireAgeIdentity } from './sealed.mjs';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import path from 'node:path';

/** The options of `stack preflight` (the CLI's OPTIONS entry): the images it renders with, as deploy takes them, and --execute. */
export type PreflightOptions = Pick<K3sOptions, 'images' | 'sourceSha' | 'tag' | 'allowUnpinned' | 'execute' | 'sshCmd'>;

/** The tag the render uses when none is given: the chart's image references only need a well-formed tag, and no image is pulled by a render. */
export const PLACEHOLDER_TAG = 'v0.0.0-preflight';

/** One check of the preflight: its group, what it proved and, when it failed, the named reason. */
export interface PreflightCheck { group: 'tools' | 'render' | 'sealed' | 'secrets' | 'seed' | 'probes'; name: string; ok: boolean; detail: string; code?: string | undefined }

/** One Secret a rendered object references: the keys it reads (none for a whole reference), who reads it and whether every reference is optional. */
export interface SecretUse { namespace: string; name: string; keys: Set<string>; whole: boolean; users: Set<string>; optional: boolean }

/** A rendered Kubernetes object, read defensively. */
type K8sObject = Record<string, any>; // reason: rendered manifests are parsed YAML of any chart

const POD_SPEC_PATHS: Readonly<Record<string, readonly string[]>> = {
  Pod: ['spec'], Deployment: ['spec', 'template', 'spec'], StatefulSet: ['spec', 'template', 'spec'], DaemonSet: ['spec', 'template', 'spec'], ReplicaSet: ['spec', 'template', 'spec'],
  Job: ['spec', 'template', 'spec'], CronJob: ['spec', 'jobTemplate', 'spec', 'template', 'spec'],
};

const at = (value: unknown, keys: readonly string[]): unknown => keys.reduce<unknown>((node, key) => (node !== null && typeof node === 'object' ? (node as Record<string, unknown>)[key] : undefined), value);
const list = (value: unknown): K8sObject[] => (Array.isArray(value) ? value.filter((item): item is K8sObject => item !== null && typeof item === 'object') : []);

/**
 * The image references the render uses: those deploy would use, and where it could not name one (no registry namespace to form `<repository>:<tag>` from, no
 * --image) a placeholder under the reserved `preflight.invalid` host: a render pulls nothing, so the reference only has to be well-formed.
 */
function renderReferences(config: DeployConfig, options: PreflightOptions): Record<string, string> {
  try { return imageReferences(config, options); } catch (error) {
    if ((error as { code?: unknown }).code !== 'STACK_IMAGE_MISSING') throw error;
    const given = options.images ?? {};
    return Object.fromEntries(Object.keys(config.images).map((service) => [service, given[service] ?? `preflight.invalid/${service}:${options.tag ?? PLACEHOLDER_TAG}`]));
  }
}

/** The objects of a `helm template` stream: each `---` document parsed alone, empty ones and comments skipped. */
export function renderedObjects(stream: string): K8sObject[] {
  return stream.replaceAll('\r', '').split(/^---[ \t]*$/mu).map((doc) => doc.trim()).filter((doc) => doc.replaceAll(/^#.*$/gmu, '').trim() !== '')
    .map((doc) => parseYaml(doc) as unknown).filter((item): item is K8sObject => item !== null && typeof item === 'object' && !Array.isArray(item));
}

/** Every Secret the pod specs of `objects` reference, by namespace and name (an object without a namespace is in `namespace`). */
export function secretUses(objects: readonly K8sObject[], namespace: string): SecretUse[] {
  const uses = new Map<string, SecretUse>();
  const use = (ns: string, name: unknown, user: string, optional: boolean, keys: readonly unknown[] | null): void => {
    if (typeof name !== 'string' || name === '') return;
    const id = `${ns}/${name}`;
    const entry = uses.get(id) ?? { namespace: ns, name, keys: new Set<string>(), whole: false, users: new Set<string>(), optional: true };
    if (keys === null) entry.whole = true; else for (const key of keys) if (typeof key === 'string' && key !== '') entry.keys.add(key);
    entry.users.add(user);
    entry.optional &&= optional;
    uses.set(id, entry);
  };
  for (const object of objects) {
    const kind = String(object.kind ?? '');
    const where = POD_SPEC_PATHS[kind];
    if (where === undefined) continue;
    const spec = at(object, where);
    if (spec === null || typeof spec !== 'object') continue;
    const ns = typeof object.metadata?.namespace === 'string' && object.metadata.namespace !== '' ? object.metadata.namespace : namespace;
    const hook = typeof object.metadata?.annotations?.['helm.sh/hook'] === 'string' ? ` (helm hook ${object.metadata.annotations['helm.sh/hook']})` : '';
    const user = `${kind}/${String(object.metadata?.name ?? '?')}${hook}`;
    const pod = spec as K8sObject;
    for (const container of [...list(pod.containers), ...list(pod.initContainers), ...list(pod.ephemeralContainers)]) {
      for (const env of list(container.env)) {
        const ref = env.valueFrom?.secretKeyRef;
        if (ref) use(ns, ref.name, user, ref.optional === true, [ref.key]);
      }
      for (const from of list(container.envFrom)) if (from.secretRef) use(ns, from.secretRef.name, user, from.secretRef.optional === true, null);
    }
    for (const volume of list(pod.volumes)) {
      if (volume.secret) use(ns, volume.secret.secretName, user, volume.secret.optional === true, Array.isArray(volume.secret.items) ? list(volume.secret.items).map((item) => item.key) : null);
      for (const source of list(volume.projected?.sources)) if (source.secret) use(ns, source.secret.name, user, source.secret.optional === true, Array.isArray(source.secret.items) ? list(source.secret.items).map((item) => item.key) : null);
    }
    for (const pull of list(pod.imagePullSecrets)) use(ns, pull.name, user, false, null);
  }
  return [...uses.values()];
}

/** The Secrets the chart renders itself, by `<namespace>/<name>`, with the names of their keys. */
function renderedSecrets(objects: readonly K8sObject[], namespace: string): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const object of objects.filter((item) => item.kind === 'Secret' && typeof item.metadata?.name === 'string')) {
    const ns = typeof object.metadata.namespace === 'string' && object.metadata.namespace !== '' ? object.metadata.namespace : namespace;
    out.set(`${ns}/${object.metadata.name}`, new Set([...Object.keys(object.data ?? {}), ...Object.keys(object.stringData ?? {})]));
  }
  return out;
}

/** The go-template that prints one line per Secret of a namespace: its name, then the NAMES of its keys. The values never leave the server. */
export const SECRET_KEYS_TEMPLATE = '{{range .items}}{{.metadata.name}}{{range $k, $v := .data}} {{$k}}{{end}}{{"\\n"}}{{end}}';

/** The Secrets of a namespace by name, with the names of their keys, from the template's lines. */
export function parseSecretKeys(stdout: string): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const line of stdout.replaceAll('\r', '').split('\n')) {
    const [name, ...keys] = line.trim().split(/\s+/u);
    if (name) out.set(name, new Set(keys));
  }
  return out;
}

/** The shell that unpacks the archive on stdin into a private directory and prints `helm template` of the release, hooks included. */
export function templateScript(k3s: K3sDeploy['k3s']): string {
  const tool = prefixOf(k3s);
  const files = ['-f', ...k3s.values.flatMap((file, index) => [`"$dir/values/${index}-${path.posix.basename(file)}"`, '-f']), '"$dir/values.generated.json"'].join(' ');
  return [
    'set -eu', 'dir=$(mktemp -d)', "trap 'rm -rf \"$dir\"' EXIT",
    'base64 -d | tar -xz -C "$dir"',
    `if [ -f "$dir/chart/Chart.lock" ]; then ${tool}helm dependency build "$dir/chart" >&2; fi`,
    `${tool}helm template ${shellQuote(k3s.release)} "$dir/chart" --namespace ${shellQuote(k3s.namespace)} ${files}`,
  ].join('\n');
}

/** The shell of one tool check: exit 0 with nothing printed when it holds, else a reason on stderr. */
const check = (name: string, script: string): { name: string; script: string } => ({ name, script });

/** The tool checks of the server, each its own command so its failure is named. */
export function toolChecks(k3s: K3sDeploy['k3s'], withAge: boolean): Array<{ name: string; script: string }> {
  const tool = prefixOf(k3s);
  return [
    k3s.sudo
      ? check('passwordless sudo (deploy.k3s.sudo)', 'sudo -n true')
      : check(`the kubeconfig ${k3s.kubeconfig} is readable without sudo`, `test -r ${shellQuote(k3s.kubeconfig)}`),
    check('helm answers', `${tool}helm version --short`),
    check('kubectl answers', `${tool}kubectl version --client=true -o json`),
    check('the cluster answers kubectl', `${tool}kubectl get --raw /readyz`),
    ...(withAge ? [check('age is usable by the deploy user, or installable without sudo (run-command)', [
      USER_AGE_PATH,
      'command -v age >/dev/null 2>&1 && exit 0',
      'case "$(uname -m)" in x86_64|amd64) ;; *) echo "age is not installed and no pinned archive matches $(uname -m)" >&2; exit 1 ;; esac',
      '{ command -v curl >/dev/null 2>&1 || command -v wget >/dev/null 2>&1; } || { echo "age is not installed and neither curl nor wget can fetch it" >&2; exit 1; }',
      'command -v sha256sum >/dev/null 2>&1 || { echo "age is not installed and sha256sum is missing to verify it" >&2; exit 1; }',
      'command -v tar >/dev/null 2>&1 || { echo "age is not installed and tar is missing to unpack it" >&2; exit 1; }',
    ].join('\n'))] : []),
  ];
}

/** The command of one probe in the probe pod: `wget` for a url (busybox wget fails on a 4xx or 5xx), `nc -z` for a tcp target. */
export function probeCommand(probe: K3sProbe): string {
  if (probe.url !== null) return `wget -q -T 10 -O /dev/null ${shellQuote(probe.url)}`;
  const [host, port] = String(probe.tcp).split(':');
  return `nc -z -w 10 ${shellQuote(host)} ${shellQuote(port)}`;
}

/** The `kubectl run` of one probe: a short pod that exits with the probe's status and is removed whatever happened. */
export function probeRun(k3s: K3sDeploy['k3s'], probe: K3sProbe, image: string, namespace: string, suffix: string): string {
  const pod = `starci-preflight-${probe.name}`.slice(0, 50).replace(/-+$/u, '') + `-${suffix}`;
  return `timeout 180 ${prefixOf(k3s)}kubectl run ${shellQuote(pod)} --namespace ${shellQuote(namespace)} --image=${shellQuote(image)} --restart=Never --rm -i --quiet `
    + `--labels=app.kubernetes.io/managed-by=starci --pod-running-timeout=120s --command -- sh -c ${shellQuote(probeCommand(probe))}`;
}

/** A short random suffix for a probe pod name. */
const suffixOf = (): string => randomBytes(3).toString('hex').slice(0, 5);

/** The keys a sealed member lacks for the Secrets the deploy makes (the values are read into memory and dropped; only names are reported). */
function sealedChecks(ctx: StackContext, config: K3sDeploy): PreflightCheck[] {
  const wanted = new Map<string, Set<string>>();
  for (const entry of config.k3s.secrets) wanted.set(entry.member, new Set([...(wanted.get(entry.member) ?? []), ...entry.keys]));
  const pull = config.registry.pullSecret;
  if (pull) wanted.set(pull.member, new Set([...(wanted.get(pull.member) ?? []), pull.usernameKey, pull.passwordKey]));
  if (wanted.size === 0) return [];
  try { requireAgeIdentity(ctx, config, 'a k3s preflight'); } catch (error) {
    return [{ group: 'sealed', name: 'the sealed members of the Secrets the deploy makes can be opened', ok: false, detail: (error as Error).message, code: 'STACK_PREFLIGHT_SEALED' }];
  }
  return [...wanted].map(([member, keys]) => {
    let opened: Record<string, unknown>;
    try { opened = openMember(ctx, config, member); } catch (error) {
      return { group: 'sealed' as const, name: `the sealed member ${member} opens`, ok: false, detail: (error as Error).message, code: 'STACK_PREFLIGHT_SEALED' };
    }
    const missing = [...keys].filter((key) => typeof opened[key] !== 'string' || opened[key] === '');
    return { group: 'sealed' as const, name: `the sealed member ${member} holds ${[...keys].join(', ')}`, ok: missing.length === 0, detail: missing.length === 0 ? 'every key has a value' : `no value for ${missing.join(', ')}: seal it with starci app secret set --env ${config.env} ${member} ${missing.join(' ')}`, ...(missing.length === 0 ? {} : { code: 'STACK_PREFLIGHT_SEALED' }) };
  });
}

/** Judges every referenced Secret against what the chart renders, what the deploy makes and what the cluster holds (names of keys only). */
export function secretChecks(uses: readonly SecretUse[], provided: { rendered: Map<string, Set<string>>; deployed: Map<string, Set<string>>; cluster: Map<string, Map<string, Set<string>>> }): PreflightCheck[] {
  return uses.map((entry) => {
    const id = `${entry.namespace}/${entry.name}`;
    const from = provided.rendered.has(id) ? 'rendered by the chart' : provided.deployed.has(id) ? 'made by the deploy' : 'on the cluster';
    const keys = provided.rendered.get(id) ?? provided.deployed.get(id) ?? provided.cluster.get(entry.namespace)?.get(entry.name);
    const readers = `${[...entry.users].join(', ')}${entry.optional ? '; every reference is optional, and the deploy still needs it' : ''}`;
    const name = `Secret ${entry.name}${entry.keys.size ? ` keys ${[...entry.keys].sort().join(', ')}` : ''} (read by ${readers})`;
    if (keys === undefined) return { group: 'secrets' as const, name, ok: false, detail: `Secret ${entry.name} does not exist in namespace ${entry.namespace}: create it on the cluster (or declare it under deploy.k3s.secrets) before the deploy`, code: 'STACK_PREFLIGHT_SECRET_MISSING' };
    const missing = [...entry.keys].filter((key) => !keys.has(key)).sort();
    if (missing.length > 0) return { group: 'secrets' as const, name, ok: false, detail: `Secret ${entry.name} (${from}) has no key ${missing.join(', ')}`, code: 'STACK_PREFLIGHT_SECRET_KEY_MISSING' };
    return { group: 'secrets' as const, name, ok: true, detail: from };
  });
}

const printed = (checks: readonly PreflightCheck[]): string[] => checks.map((entry) => `${entry.ok ? 'PASS' : 'FAIL'}  ${entry.group}: ${entry.name}  ${entry.code ? `${entry.code}: ` : ''}${entry.detail}`);

/** What the server says in one line, credentials masked by `said` (a failed tool or render). */
const reason = (result: { status: number; stdout: string; stderr: string }): string => said(result) || `exit ${result.status}`;

/** `stack preflight`: dry run unless --execute. See the head of this file. */
export async function preflightK3s(ctx: StackContext, config: DeployConfig, options: PreflightOptions = {}, deps: RunnerDeps = {}): Promise<ActionResult> {
  const k3s = reachable(k3sOf(config), 'preflight');
  checkSha(options);
  const named = options.tag !== undefined || options.sourceSha !== undefined || Object.keys(options.images ?? {}).length > 0;
  const renderOptions = named ? options : { ...options, tag: PLACEHOLDER_TAG };
  const refs = renderReferences(config, renderOptions);
  const files = archive(k3s, generatedValues(config, refs, renderOptions));
  const { preflight, commands } = k3s.k3s;
  // Refused here too, before the images are built: a pinned standard nothing says how to load (STACK_K3S_SEED_UNDECLARED).
  const seeds = seedState(k3s);
  const withAge = Object.values(commands).some((command) => command.stdin !== null);
  const plan = [
    `preflight: ${k3s.k3s.release} in ${k3s.k3s.namespace}: the server tools (helm, kubectl${withAge ? ', age for run-command' : ''}) as the deploy user reaches them`,
    `preflight: helm template of ${k3s.k3s.chart} with ${k3s.k3s.values.join(', ')} and the generated values${named ? '' : ` (image tag ${PLACEHOLDER_TAG}: no image is pulled by a render)`}`,
    'preflight: every Secret and key the rendered manifests reference (optional ones included) rendered by the chart, made by the deploy or on the cluster, read by key NAME only',
    ...(seeds.state === 'declared' ? [`preflight: the CronJob ${seeds.seed.cronJob} and the StatefulSet ${seeds.seed.database} the seed step runs in, rendered by the chart or on the cluster`] : []),
    ...preflight.probes.map((probe) => `preflight: probe ${probe.name} from inside the cluster: ${probe.url ?? `tcp ${probe.tcp}`}`),
  ];
  const data = { release: k3s.k3s.release, namespace: k3s.k3s.namespace, probes: preflight.probes.map((probe) => probe.name) };
  if (options.execute !== true) return { ok: true, lines: [...plan.map((line) => `dry run: would ${line.slice('preflight: '.length)}`), 'dry run: nothing was read; add --execute'], data: { ...data, checks: [] } };
  const checks: PreflightCheck[] = [...sealedChecks(ctx, k3s)];
  return withRunner(ctx, config, options, deps, (run: Runner, notes): ActionResult => {
    const tool = prefixOf(k3s.k3s);
    for (const item of toolChecks(k3s.k3s, withAge)) {
      const result = run(item.script);
      checks.push({ group: 'tools', name: item.name, ok: result.status === 0, detail: result.status === 0 ? 'ok' : reason(result), ...(result.status === 0 ? {} : { code: 'STACK_PREFLIGHT_TOOL' }) });
    }
    const toolsOk = checks.every((entry) => entry.group !== 'tools' || entry.ok);
    const finish = (): ActionResult => {
      const ok = checks.every((entry) => entry.ok);
      const failed = checks.filter((entry) => !entry.ok);
      const verdict = ok ? `preflight green: ${k3s.k3s.release} in ${k3s.k3s.namespace} can be deployed` : `preflight red: ${failed.length} check(s) failed (${[...new Set(failed.map((entry) => entry.code))].join(', ')}); nothing was built or deployed`;
      return { ok, lines: [...notes, ...printed(checks), verdict], data: { ...data, checks: checks.map(({ group, name, ok: passed, code }) => ({ group, name, ok: passed, ...(code ? { code } : {}) })) } };
    };
    if (!toolsOk) return finish();
    const rendered = run(templateScript(k3s.k3s), { input: packBase64(files) });
    let objects: K8sObject[] = [];
    if (rendered.status === 0) {
      try { objects = renderedObjects(rendered.stdout); } catch (error) {
        checks.push({ group: 'render', name: `helm template ${k3s.k3s.release}`, ok: false, detail: `the rendered manifests are no YAML: ${(error as Error).message.split('\n')[0]}`, code: 'STACK_PREFLIGHT_RENDER' });
        return finish();
      }
    }
    checks.push({ group: 'render', name: `helm template ${k3s.k3s.release}`, ok: rendered.status === 0, detail: rendered.status === 0 ? `${objects.length} object(s)` : reason(rendered), ...(rendered.status === 0 ? {} : { code: 'STACK_PREFLIGHT_RENDER' }) });
    if (rendered.status !== 0) return finish();
    const uses = secretUses(objects, k3s.k3s.namespace);
    const chartSecrets = renderedSecrets(objects, k3s.k3s.namespace);
    const deployed = new Map<string, Set<string>>(k3s.k3s.secrets.map((entry) => [`${k3s.k3s.namespace}/${entry.name}`, new Set(entry.keys)]));
    if (config.registry.pullSecret) deployed.set(`${k3s.k3s.namespace}/${config.registry.pullSecret.name}`, new Set(['.dockerconfigjson']));
    const cluster = new Map<string, Map<string, Set<string>>>();
    for (const ns of [...new Set(uses.filter((entry) => !chartSecrets.has(`${entry.namespace}/${entry.name}`) && !deployed.has(`${entry.namespace}/${entry.name}`)).map((entry) => entry.namespace))]) {
      const listed = run(`${tool}kubectl get secrets --namespace ${shellQuote(ns)} -o go-template=${shellQuote(SECRET_KEYS_TEMPLATE)}`);
      if (listed.status !== 0) throw failure('STACK_PREFLIGHT_SECRETS_UNREADABLE', `kubectl could not list the Secrets of ${ns} (names and key names only): ${reason(listed)}`);
      cluster.set(ns, parseSecretKeys(listed.stdout));
    }
    checks.push(...secretChecks(uses, { rendered: chartSecrets, deployed, cluster }));
    if (seeds.state === 'declared') for (const [kind, name] of [['CronJob', seeds.seed.cronJob], ['StatefulSet', seeds.seed.database]] as const) {
      const rendered = objects.some((item) => item.kind === kind && item.metadata?.name === name);
      const ok = rendered || run(`${tool}kubectl get ${kind.toLowerCase()} ${shellQuote(name)} --namespace ${shellQuote(k3s.k3s.namespace)} -o name`).status === 0;
      checks.push({ group: 'seed', name: `${kind} ${name} (deploy.k3s.seed)`, ok, detail: rendered ? 'rendered by the chart' : ok ? 'on the cluster' : `neither the chart renders it nor ${k3s.k3s.namespace} holds it: name the workload as it is in the namespace`, ...(ok ? {} : { code: 'STACK_K3S_SEED_POD' }) });
    }
    if (preflight.probes.length > 0 && preflight.image !== null) {
      const exists = run(`${tool}kubectl get namespace ${shellQuote(k3s.k3s.namespace)} -o name`).status === 0;
      const ns = exists ? k3s.k3s.namespace : 'default';
      for (const probe of preflight.probes) {
        const result = run(probeRun(k3s.k3s, probe, preflight.image, ns, suffixOf()));
        checks.push({ group: 'probes', name: `${probe.name}: ${probe.url ?? `tcp ${probe.tcp}`} (from namespace ${ns})`, ok: result.status === 0, detail: result.status === 0 ? 'reachable' : `not reachable from inside the cluster: ${reason(result)}`, ...(result.status === 0 ? {} : { code: 'STACK_PREFLIGHT_PROBE' }) });
      }
    }
    return finish();
  });
}
