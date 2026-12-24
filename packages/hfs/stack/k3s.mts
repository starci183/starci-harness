// k3s.mts - the `starci app stack` verbs of a k3s environment (runtime k3s, deploy.kind k3s; contexts/project/production.md "Deploy targets"):
//   render    the helm values of a release (values.generated.json) and the Secrets, by name; no server is reached
//   deploy    ships the chart and the values over the sealed SSH remote and runs `helm upgrade --install --atomic` there; dry run unless --execute.
//             --tag v<version> deploys the images of a release tag (image.tag); --rollback-on-fail rolls the release back when a check fails after the upgrade
//   verify    the declared public HTTP journeys, and the release and its workloads on the server
//   status    the helm release (status, revision, history) and the readiness of its workloads, read-only
//   rotate-login  (rotate-login.mts) a database login's password, made on the server, written into the cluster's Secret keys
//   rollback  `helm rollback` to the previous revision or --release <revision>; dry run unless --execute
//   seed      (k3s-seed.mts) the seed step alone: a deploy runs it after the upgrade and before the checks (`deploy.k3s.seed`)
//   preflight (preflight.mts) the render, the referenced Secrets by key name, the probes and the server tools, before a release builds its images
// The server is reached exactly as the Swarm verbs reach it (remote.mts: the sealed owner-machine session, --ssh-cmd, or the CI alias after `connect`).
// Kubernetes Secrets are made from the sealed members and go to `kubectl apply -f -` on stdin, never into an argument, a file, a line or the journal.
import path from 'node:path';
import type { DeployConfig, K3sConfig } from './config.mjs';
import type { StackContext } from './context.mjs';
import { failure, refusal } from './errors.mjs';
import { filesBelow, packBase64 } from './k3s-pack.mjs';
import type { PackFile } from './k3s-pack.mjs';
import { isImageReference } from './digest.mjs';
import { runCheck, probeHttp } from './verify.mjs';
import type { CheckResult } from './verify.mjs';
import { shellQuote, withRunner } from './remote.mjs';
import { seedAfterUpgrade, seedState, UNDECLARED_SEED } from './k3s-seed.mjs';
import type { SeedSeams } from './k3s-seed.mjs';
import { seedPlanLine } from './seeds.mjs';
import type { ActionResult, Runner, RunnerDeps, SshOptions } from './remote.mjs';
import { openMember, requireAgeIdentity } from './sealed.mjs';
import { imageRepository } from '../runtime/scripts/hfs/stack-images-registry.mjs';
import { imageNameOf } from '../runtime/scripts/hfs/stack-deploy-config.mjs';
import { eachInOrder } from '../runtime/scripts/lib/in-order.mjs';
import fs from 'node:fs';

/** The values file the render writes and the deploy ships last, so it wins over the committed value files. */
export const GENERATED_VALUES = 'values.generated.json';

/** The options of the k3s verbs (the CLI's OPTIONS entries of render, deploy, verify, rollback and status). */
export interface K3sOptions extends SshOptions {
  images?: Record<string, string> | undefined;
  sourceSha?: string | undefined;
  /** A release tag (v<version>): every image is `<repository>:<tag>` and the chart's image.tag is the tag (the images CI tagged on that release). */
  tag?: string | undefined;
  /** deploy: when a check fails after the upgrade, `helm rollback` to the revision that ran before it (CI's tag deploy sets it). */
  rollbackOnFail?: boolean | undefined;
  out?: string | null | undefined;
  allowUnpinned?: boolean | undefined;
  execute?: boolean | undefined;
  timeoutSeconds?: number | undefined;
  retrySeconds?: number | undefined;
  skipPublic?: boolean | undefined;
  skipInternal?: boolean | undefined;
  release?: string | null | undefined;
}

/** A k3s environment's configuration, with its k3s block present (a k3s verb refuses anything else). */
export type K3sDeploy = DeployConfig & { k3s: K3sConfig };

const SOURCE_SHA = /^[0-9a-f]{7,64}$/u;
/** A release tag: v<major>.<minor>.<patch>, an optional pre-release or build suffix (the tag ci.yml's release run checks against package.json). */
const RELEASE_TAG = /^v[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?$/u;
const REVISION = /^[1-9][0-9]{0,8}$/u;

export function k3sOf(config: DeployConfig): K3sDeploy {
  if (config.kind !== 'k3s' || !config.k3s) throw refusal('STACK_K3S_NOT_K3S', `environment ${config.env} is not a k3s environment (runtime k3s, deploy.kind k3s)`);
  return config as K3sDeploy;
}

/** A verb that reaches the server: refused for an environment that names no server (no `deploy.remote`), whose release is rolled by hand. */
export function reachable(config: K3sDeploy, verb: string): K3sDeploy {
  if (!config.k3s.remote) throw refusal('STACK_K3S_NO_REMOTE', `environment ${config.env} names no server (deploy.remote), so stack ${verb} does not reach it: roll the release by hand on the server with the values stack render writes, or declare deploy.remote`);
  return config;
}

/** The image tag a deploy names: the release tag when given, else sha-<sha>, else none. */
const tagOf = (options: K3sOptions): string | undefined => options.tag ?? (options.sourceSha ? `sha-${options.sourceSha}` : undefined);

/** The image reference of every service of `deploy.images`: the `--image` given, else `<repository>:<tag>` (the release tag, or sha-<sha>) for a registry with a namespace. */
export function imageReferences(config: DeployConfig, options: K3sOptions): Record<string, string> {
  const given = options.images ?? {};
  const tag = tagOf(options);
  const unknown = Object.keys(given).filter((service) => !Object.hasOwn(config.images, service));
  if (unknown.length > 0) throw refusal('STACK_IMAGE_UNKNOWN', `${unknown.join(', ')} is not an image of the deploy block`);
  const refs: Record<string, string> = {};
  for (const [service, entry] of Object.entries(config.images)) {
    const explicit = given[service];
    if (explicit !== undefined) {
      if (!isImageReference(explicit, options.allowUnpinned === true)) throw refusal('STACK_IMAGE_UNPINNED', `the image of ${service} must be a registry reference pinned by @sha256 digest`);
      refs[service] = explicit;
    } else if (config.registry.namespace && tag !== undefined) {
      refs[service] = `${imageRepository({ registry: { host: config.registry.host, namespace: config.registry.namespace ?? null }, owner: '', project: config.project, app: imageNameOf(entry) })}:${tag}`;
    } else {
      throw refusal('STACK_IMAGE_MISSING', `no image given for ${service}: pass --image ${service}=<repository@sha256:digest>${config.registry.namespace ? ', --tag v<version> or --sha <commit>' : ''}`);
    }
  }
  return refs;
}

/** The helm values this tool generates: the registry and the image of each service (a chart reads `images.<service>`, or `image.repositoryPrefix` and `image.tag`). */
export function generatedValues(config: DeployConfig, refs: Record<string, string>, options: Pick<K3sOptions, 'sourceSha' | 'tag'>): Record<string, unknown> {
  const values: Record<string, unknown> = { images: refs };
  const tag = tagOf(options);
  if (config.registry.namespace) values.image = { repositoryPrefix: `${config.registry.host}/${config.registry.namespace}`, ...(tag ? { tag } : {}) };
  values.registry = { host: config.registry.host, ...(config.registry.pullSecret ? { pullSecretName: config.registry.pullSecret.name } : {}) };
  return values;
}

/** One Kubernetes object of the apply: its kind and name (the render prints these) and the manifest (secret values inside; never printed). */
interface Manifest { kind: string; name: string; object: Record<string, unknown> }

const labels = { 'app.kubernetes.io/managed-by': 'starci' };

/** The Namespace and every Secret of the environment: the declared Secrets from their sealed members, and the registry pull Secret. */
export function manifests(ctx: StackContext, config: K3sDeploy, { open = true }: { open?: boolean } = {}): Manifest[] {
  const { k3s } = config;
  const out: Manifest[] = [{ kind: 'Namespace', name: k3s.namespace, object: { apiVersion: 'v1', kind: 'Namespace', metadata: { name: k3s.namespace, labels } } }];
  const secret = (name: string, type: string, data: Record<string, string>): Manifest => ({ kind: 'Secret', name, object: { apiVersion: 'v1', kind: 'Secret', metadata: { name, namespace: k3s.namespace, labels }, type, stringData: data } });
  const opened = new Map<string, Record<string, unknown>>();
  const member = (slug: string): Record<string, unknown> => {
    let map = opened.get(slug);
    if (map === undefined) { map = openMember(ctx, config, slug); opened.set(slug, map); }
    return map;
  };
  for (const entry of k3s.secrets) {
    const data: Record<string, string> = {};
    if (open) for (const key of entry.keys) {
      const value = member(entry.member)[key];
      if (typeof value !== 'string' || value === '') throw refusal('STACK_SECRET_MISSING', `the sealed member ${entry.member} has no value for ${key}`);
      data[key] = value;
    }
    out.push(secret(entry.name, 'Opaque', data));
  }
  const pull = config.registry.pullSecret;
  if (pull) {
    let auths: Record<string, unknown> = {};
    if (open) {
      const map = member(pull.member);
      const user = map[pull.usernameKey];
      const token = map[pull.passwordKey];
      if (typeof user !== 'string' || user === '' || typeof token !== 'string' || token === '') throw refusal('STACK_SECRET_MISSING', `the sealed member ${pull.member} has no ${pull.usernameKey} or ${pull.passwordKey} for the registry pull secret`);
      auths = { [config.registry.host]: { username: user, password: token, auth: Buffer.from(`${user}:${token}`).toString('base64') } };
    }
    out.push(secret(pull.name, 'kubernetes.io/dockerconfigjson', { '.dockerconfigjson': JSON.stringify({ auths }) }));
  }
  return out;
}

/** The sources and the order of the archive: the chart under `chart/`, the committed value files under `values/`, the generated values last. */
export function archive(config: K3sDeploy, generated: Record<string, unknown>): PackFile[] {
  const { k3s } = config;
  const chartDir = path.join(config.repoRoot, k3s.chart);
  if (!fs.existsSync(path.join(chartDir, 'Chart.yaml'))) throw refusal('STACK_K3S_CHART', `${k3s.chart}/Chart.yaml does not exist`);
  const values = k3s.values.map((file, index) => ({ name: `values/${index}-${path.posix.basename(file)}`, data: fs.readFileSync(path.join(config.envDir, file)) }));
  return [...filesBelow(chartDir, 'chart'), ...values, { name: GENERATED_VALUES, data: Buffer.from(`${JSON.stringify(generated, null, 2)}\n`) }];
}

/** `env KUBECONFIG=<file> ` behind sudo when the environment says so: the prefix of every helm and kubectl command on the server. */
export const prefixOf = (k3s: K3sConfig): string => `${k3s.sudo ? 'sudo ' : ''}env KUBECONFIG=${shellQuote(k3s.kubeconfig)} `;

/** The shell that unpacks the archive on stdin into a private directory, runs helm and removes the directory, whatever helm did. */
export function installScript(k3s: K3sConfig, timeoutSeconds: number): string {
  const tool = prefixOf(k3s);
  const files = ['-f', ...k3s.values.flatMap((file, index) => [`"$dir/values/${index}-${path.posix.basename(file)}"`, '-f']), `"$dir/${GENERATED_VALUES}"`].join(' ');
  return [
    'set -eu', 'dir=$(mktemp -d)', "trap 'rm -rf \"$dir\"' EXIT",
    'base64 -d | tar -xz -C "$dir"',
    `if [ -f "$dir/chart/Chart.lock" ]; then ${tool}helm dependency build "$dir/chart" >&2; fi`,
    `${tool}helm upgrade --install ${shellQuote(k3s.release)} "$dir/chart" --namespace ${shellQuote(k3s.namespace)} --atomic --wait --timeout ${timeoutSeconds}s ${files}`,
  ].join('\n');
}

const secondsOf = (config: K3sDeploy, options: K3sOptions): number => options.timeoutSeconds ?? config.k3s.timeoutSeconds;

export function checkSha(options: Pick<K3sOptions, 'sourceSha' | 'tag'>): void {
  if (options.sourceSha !== undefined && !SOURCE_SHA.test(options.sourceSha)) throw refusal('STACK_SOURCE_SHA_INVALID', 'sourceSha must be 7 to 64 lowercase hex characters');
  if (options.tag !== undefined && !RELEASE_TAG.test(options.tag)) throw refusal('STACK_RELEASE_TAG_INVALID', `--tag takes a release tag v<major>.<minor>.<patch>, not ${JSON.stringify(options.tag)}`);
  if (options.tag !== undefined && options.sourceSha !== undefined) throw refusal('STACK_USAGE', '--tag and --sha both name the images: give one');
}

/** `stack render`: the generated helm values and the objects the deploy applies, by name. Writes `values.generated.json` into --out when given. */
export async function renderK3s(ctx: StackContext, config: DeployConfig, options: K3sOptions = {}): Promise<ActionResult> {
  const k3s = k3sOf(config);
  checkSha(options);
  const refs = imageReferences(config, options);
  const generated = generatedValues(config, refs, options);
  const planned = manifests(ctx, k3s, { open: false });
  const lines = [`render: ${k3s.k3s.release} in namespace ${k3s.k3s.namespace} from ${k3s.k3s.chart}`, ...k3s.k3s.values.map((file) => `values: ${file}`), `values: ${GENERATED_VALUES} (generated)`,
    ...Object.entries(refs).map(([service, ref]) => `image: ${service} ${ref}`), ...planned.map((item) => `apply: ${item.kind} ${item.name}`)];
  if (options.out) {
    fs.mkdirSync(options.out, { recursive: true });
    fs.writeFileSync(path.join(options.out, GENERATED_VALUES), `${JSON.stringify(generated, null, 2)}\n`);
    lines.push(`wrote ${path.join(options.out, GENERATED_VALUES)}`);
  } else lines.push(JSON.stringify(generated, null, 2));
  return { ok: true, lines, data: { release: k3s.k3s.release, namespace: k3s.k3s.namespace, images: refs, objects: planned.map((item) => `${item.kind}/${item.name}`) } };
}

/** What the failing remote command said, one line, for the refusal. */
export const said = (result: { stdout: string; stderr: string }): string => (result.stderr.trim() || result.stdout.trim()).split(/\r?\n/u).slice(-3).join(' | ').slice(0, 400);

/** A URL's user and password, masked before any server output reaches a CI log. */
const masked = (text: string): string => text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/giu, '$1***:***@');

/**
 * What the server says of a failed `helm upgrade`, read-only: the warning events of the namespace and the last lines of every failed Job's pods
 * (a failed hook Job survives the atomic rollback until the next attempt replaces it). Credentials inside URLs are masked; nothing is printed when a
 * command fails, since the diagnosis must never hide the failure it explains.
 */
export function failureDiagnostics(run: Runner, k3s: K3sConfig): string[] {
  const tool = prefixOf(k3s);
  const ns = shellQuote(k3s.namespace);
  const lines: string[] = [];
  const jobs = run(`${tool}kubectl get jobs --namespace ${ns} -o json`);
  const items = Array.isArray(objectOf(json(jobs.stdout)).items) ? objectOf(json(jobs.stdout)).items as Array<Record<string, any>> : [];
  for (const job of items.filter((item) => Number(item.status?.failed ?? 0) > 0)) {
    const name = String(job.metadata?.name ?? '');
    if (!/^[a-z0-9.-]+$/u.test(name)) continue;
    const logs = run(`${tool}kubectl logs --namespace ${ns} job/${name} --all-containers --tail=40`);
    lines.push(`diagnose: job ${name} failed ${Number(job.status?.failed)} time(s); its last log lines:`);
    lines.push(...masked(`${logs.stdout}${logs.stderr}`).trim().split(/\r?\n/u).filter(Boolean).slice(-40).map((line) => `  ${line}`));
  }
  const events = run(`${tool}kubectl get events --namespace ${ns} --field-selector type=Warning --sort-by=.lastTimestamp -o custom-columns=OBJECT:.involvedObject.name,REASON:.reason,MESSAGE:.message --no-headers`);
  const recent = masked(events.stdout).trim().split(/\r?\n/u).filter(Boolean).slice(-15);
  if (recent.length > 0) lines.push('diagnose: warning events of the namespace (newest last):', ...recent.map((line) => `  ${line}`));
  return lines;
}

/** The public and internal checks of the release, shared by `verify` and the end of `deploy`. */
async function runChecks(ctx: StackContext, config: K3sDeploy, run: Runner | null, options: K3sOptions): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  if (options.skipPublic !== true) await eachInOrder(config.verify.http, (check) => runCheck(ctx, results, check.name, () => probeHttp(ctx, check), { retry: check.retry, retrySeconds: options.retrySeconds ?? 180 }));
  if (run !== null && options.skipInternal !== true) {
    const found = readRelease(run, config);
    results.push({ name: `release ${config.k3s.release} is deployed`, ok: found.status === 'deployed', detail: `${found.status ?? 'not found'}${found.revision ? ` revision ${found.revision}` : ''}` });
    results.push({ name: 'every workload is ready', ok: found.workloads.every((item) => item.ready), detail: found.workloads.length === 0 ? 'no workload' : found.workloads.map((item) => `${item.name} ${item.readyReplicas}/${item.replicas}`).join(', ') });
  }
  return results;
}

/** What `helm status` and `kubectl get` say of the release. */
interface ReleaseState { status: string | null; revision: number | null; workloads: Array<{ name: string; replicas: number; readyReplicas: number; ready: boolean }>; history: Array<{ revision: number; status: string; chart: string; updated: string }> }

export const json = (text: string): unknown => { try { return JSON.parse(text); } catch { return null; } };
export const objectOf = (value: unknown): Record<string, any> => (value !== null && typeof value === 'object' ? value as Record<string, any> : {}); // reason: server JSON read defensively below

/** Reads the release and its workloads from the server (two read-only commands). A release that does not exist reads as status null. */
function readRelease(run: Runner, config: K3sDeploy): ReleaseState {
  const { k3s } = config;
  const tool = prefixOf(k3s);
  const status = run(`${tool}helm status ${shellQuote(k3s.release)} --namespace ${shellQuote(k3s.namespace)} -o json`);
  const history = run(`${tool}helm history ${shellQuote(k3s.release)} --namespace ${shellQuote(k3s.namespace)} --max 10 -o json`);
  const workloads = run(`${tool}kubectl get deployments,statefulsets --namespace ${shellQuote(k3s.namespace)} -l ${shellQuote(`app.kubernetes.io/instance=${k3s.release}`)} -o json`);
  const info = objectOf(json(status.stdout)).info;
  const rows = Array.isArray(json(history.stdout)) ? json(history.stdout) as Array<Record<string, unknown>> : [];
  const items = Array.isArray(objectOf(json(workloads.stdout)).items) ? objectOf(json(workloads.stdout)).items as Array<Record<string, any>> : [];
  return {
    status: status.status === 0 && typeof objectOf(info).status === 'string' ? objectOf(info).status : null,
    revision: status.status === 0 && Number.isInteger(objectOf(json(status.stdout)).version) ? objectOf(json(status.stdout)).version : null,
    workloads: items.map((item) => {
      const replicas = Number(item.spec?.replicas ?? 1);
      const readyReplicas = Number(item.status?.readyReplicas ?? 0);
      return { name: String(item.metadata?.name ?? '?'), replicas, readyReplicas, ready: readyReplicas >= replicas };
    }),
    history: rows.map((row) => ({ revision: Number(row.revision), status: String(row.status), chart: String(row.chart ?? ''), updated: String(row.updated ?? '') })),
  };
}

const printed = (results: CheckResult[]): string[] => results.map((entry) => `${entry.ok ? 'PASS' : 'FAIL'}  ${entry.name}  ${entry.detail}`);

/** `stack verify`: the declared public journeys, then the release and its workloads on the server. */
export async function verifyK3s(ctx: StackContext, config: DeployConfig, options: K3sOptions = {}, deps: RunnerDeps = {}): Promise<ActionResult> {
  const k3s = options.skipInternal === true ? k3sOf(config) : reachable(k3sOf(config), 'verify');
  const results = options.skipInternal === true
    ? await runChecks(ctx, k3s, null, options)
    : await withRunner(ctx, config, options, deps, (run) => runChecks(ctx, k3s, run, options));
  return { ok: results.every((entry) => entry.ok), lines: printed(results), data: { checks: results.map(({ name, ok }) => ({ name, ok })) } };
}

/** `stack status`: the release, its history and the readiness of its workloads. ok is false when the release is not deployed or a workload is not ready. */
export async function statusK3s(ctx: StackContext, config: DeployConfig, options: K3sOptions = {}, deps: RunnerDeps = {}): Promise<ActionResult> {
  const k3s = reachable(k3sOf(config), 'status');
  const state = await withRunner(ctx, config, options, deps, (run) => readRelease(run, k3s));
  if (state.status === null) return { ok: true, lines: [`status: ${k3s.k3s.release} has no helm release in ${k3s.k3s.namespace}`], data: { release: null, history: [], workloads: [] } };
  const ready = state.workloads.every((item) => item.ready);
  const lines = [`status: ${k3s.k3s.release} ${state.status}, revision ${state.revision ?? '?'}`, ...state.workloads.map((item) => `${item.ready ? 'PASS' : 'DRIFT'}  ${item.name}  ${item.readyReplicas}/${item.replicas} ready`),
    ...state.history.map((row) => `history: revision ${row.revision} ${row.status} ${row.chart}`)];
  return { ok: state.status === 'deployed' && ready, lines, data: { release: state.status, revision: state.revision, history: state.history, workloads: state.workloads } };
}

/** `stack deploy`: dry run unless --execute. Applies the Namespace and the Secrets, ships the chart, runs `helm upgrade --install --atomic`, then verifies. */
export async function deployK3s(ctx: StackContext, config: DeployConfig, options: K3sOptions = {}, deps: RunnerDeps & { seams?: SeedSeams } = {}): Promise<ActionResult> {
  const k3s = reachable(k3sOf(config), 'deploy');
  checkSha(options);
  const refs = imageReferences(config, options);
  const generated = generatedValues(config, refs, options);
  const files = archive(k3s, generated);
  const timeout = secondsOf(k3s, options);
  // Refused before anything is deployed: a pinned standard nothing says how to load (STACK_K3S_SEED_UNDECLARED).
  const seeds = seedState(k3s);
  const plan = [`deploy: helm upgrade --install --atomic ${k3s.k3s.release} (${k3s.k3s.chart}) in ${k3s.k3s.namespace}, timeout ${timeout}s`, ...Object.entries(refs).map(([service, ref]) => `image: ${service} ${ref}`),
    ...manifests(ctx, k3s, { open: false }).map((item) => `apply: ${item.kind} ${item.name}`), `ship: ${files.length} file(s)`,
    ...(seeds.state === 'declared' ? [seedPlanLine(config.repoRoot, config.env)] : seeds.state === 'undeclared' ? [UNDECLARED_SEED] : [])];
  const data = { release: k3s.k3s.release, namespace: k3s.k3s.namespace, images: refs, files: files.length };
  if (options.execute !== true) return { ok: true, lines: [...plan.map((line) => `dry run: would ${line}`), 'dry run: nothing was changed; add --execute'], data };
  requireAgeIdentity(ctx, config, 'a k3s deploy');
  const apply = JSON.stringify({ apiVersion: 'v1', kind: 'List', items: manifests(ctx, k3s).map((item) => item.object) });
  const archiveText = packBase64(files);
  return withRunner(ctx, config, options, deps, async (run, notes): Promise<ActionResult> => {
    const tool = prefixOf(k3s.k3s);
    const applied = run(`${tool}kubectl apply -f -`, { input: apply });
    if (applied.status !== 0) throw failure('STACK_K3S_APPLY', `kubectl apply of the namespace and the Secrets failed: ${said(applied)}`);
    const installed = run(installScript(k3s.k3s, timeout), { input: archiveText });
    if (installed.status !== 0) return { ok: false, lines: [...notes, ...plan, `FAIL  helm upgrade --install --atomic ${k3s.k3s.release}: ${said(installed)}`, 'the release was rolled back by --atomic', ...failureDiagnostics(run, k3s.k3s)], data: { ...data, deployed: false } };
    // The content after the upgrade (its commands are the new release's) and before the checks; a seed that fails is a failed check.
    const seeded = await seedAfterUpgrade(ctx, k3s, run, deps.seams);
    plan.push(...(seeded?.lines ?? []));
    const checks = [...(seeded === null ? [] : [{ name: 'seed', ok: seeded.ok, detail: seeded.detail }]), ...await runChecks(ctx, k3s, run, options)];
    const ok = checks.every((entry) => entry.ok);
    const done = { ...data, deployed: true, checks: checks.map(({ name, ok: passed }) => ({ name, ok: passed })) };
    if (ok) return { ok, lines: [...notes, ...plan, `deployed ${k3s.k3s.release}`, ...printed(checks)], data: done };
    if (options.rollbackOnFail !== true) return { ok, lines: [...notes, ...plan, `deployed ${k3s.k3s.release}`, ...printed(checks), `a check failed: roll back with starci app stack rollback --env ${config.env} --execute`], data: done };
    const back = rollBackAfterFailedCheck(run, k3s, timeout);
    return { ok: false, lines: [...notes, ...plan, `deployed ${k3s.k3s.release}`, ...printed(checks), ...back.lines], data: { ...done, rolledBack: back.rolledBack, ...(back.to === null ? {} : { rolledBackTo: back.to }) } };
  });
}

/**
 * `deploy --rollback-on-fail`: a check failed after `helm upgrade` succeeded, so the release is rolled back to the revision that ran before it (the
 * highest revision below the current one). A first install has none: nothing is rolled back and the release stays for the owner to read.
 */
function rollBackAfterFailedCheck(run: Runner, config: K3sDeploy, timeout: number): { rolledBack: boolean; to: number | null; lines: string[] } {
  const { k3s } = config;
  const state = readRelease(run, config);
  const current = state.revision;
  const previous = current === null ? undefined : state.history.map((row) => row.revision).filter((revision) => revision < current).sort((a, b) => b - a)[0];
  if (current === null || previous === undefined) return { rolledBack: false, to: null, lines: [`a check failed and ${k3s.release} has no revision before ${current ?? 'this one'}: nothing to roll back to (a first install stays for the owner to read)`] };
  const rolled = run(`${prefixOf(k3s)}helm rollback ${shellQuote(k3s.release)} ${shellQuote(String(previous))} --namespace ${shellQuote(k3s.namespace)} --wait --timeout ${timeout}s`);
  if (rolled.status !== 0) return { rolledBack: false, to: previous, lines: [`FAIL  helm rollback ${k3s.release} ${previous} after a failed check: ${said(rolled)}`] };
  return { rolledBack: true, to: previous, lines: [`a check failed: rolled back ${k3s.release} to revision ${previous} (from ${current}); services are restored, data never is`] };
}

/** `stack rollback`: `helm rollback` to --release <revision> or the revision before the current one; dry run unless --execute. */
export async function rollbackK3s(ctx: StackContext, config: DeployConfig, options: K3sOptions = {}, deps: RunnerDeps = {}): Promise<ActionResult> {
  const k3s = reachable(k3sOf(config), 'rollback');
  if (options.release !== null && options.release !== undefined && !REVISION.test(options.release)) throw refusal('STACK_K3S_REVISION', '--release takes a helm revision number');
  const timeout = secondsOf(k3s, options);
  return withRunner(ctx, config, options, deps, (run): ActionResult => {
    const state = readRelease(run, k3s);
    if (state.revision === null) throw refusal('STACK_K3S_NO_RELEASE', `${k3s.k3s.release} has no helm release in ${k3s.k3s.namespace}: nothing to roll back`);
    const target = options.release ?? String(state.history.filter((row) => row.revision < (state.revision as number)).map((row) => row.revision).sort((a, b) => b - a)[0] ?? '');
    if (target === '') throw refusal('STACK_K3S_NO_PREVIOUS', `revision ${state.revision} is the only revision of ${k3s.k3s.release}: nothing to roll back to`);
    const plan = `helm rollback ${k3s.k3s.release} ${target} (from revision ${state.revision}) in ${k3s.k3s.namespace}, timeout ${timeout}s; services are restored, data never is`;
    const data = { release: k3s.k3s.release, from: state.revision, to: Number(target) };
    if (options.execute !== true) return { ok: true, lines: [`dry run: would ${plan}`, 'dry run: nothing was changed; add --execute'], data };
    const tool = prefixOf(k3s.k3s);
    const rolled = run(`${tool}helm rollback ${shellQuote(k3s.k3s.release)} ${shellQuote(target)} --namespace ${shellQuote(k3s.k3s.namespace)} --wait --timeout ${timeout}s`);
    if (rolled.status !== 0) return { ok: false, lines: [`FAIL  ${plan}: ${said(rolled)}`], data: { ...data, rolledBack: false } };
    return { ok: true, lines: [`rolled back: ${plan}`], data: { ...data, rolledBack: true } };
  });
}
