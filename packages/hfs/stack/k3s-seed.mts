// k3s-seed.mts - the seed step of a k3s environment (contexts/project/data/seed-k3s.yaml, contexts/project/data/seed-levels.yaml; `deploy.k3s.seed`), the same step a Swarm deploy runs:
//   deploy    after `helm upgrade` succeeded and before the checks, so a data command is the new release's; a seed that fails is a failed check of the deploy
//   seed      `starci app stack seed --env <env>/<stack> [--execute]`: the step alone, on a release already installed; the dry run reads the receipts and plans
// What an environment loads is read where the verb runs (the pinned standard through git, with the credential that machine already has) and streamed to the
// server on stdin: the server holds no repository credential and no file of it. Two doors reach the cluster, both `kubectl exec` over the one SSH remote:
//   database  psql in the StatefulSet `deploy.k3s.seed.database`, under the credentials that pod holds (the receipts live in its own database);
//   commands  one pod made from the template of the CronJob `deploy.k3s.seed.cronJob` (the release's image, environment and Secrets of its jobs), sleeping
//             instead of running the job, made when the first command runs, deleted at the end and ended by its own deadline when this process dies.
// An exit code proves nothing here: a pinned standard must answer its import report, and is then read back through the same door (standard-load.mts `confirm`).
import type { DbTarget } from '../db/postgres.mjs';
import { ownExecTarget } from '../db/postgres.mjs';
import type { DeployConfig, K3sSeed } from './config.mjs';
import type { RunResult, StackContext } from './context.mjs';
import { failure, refusal } from './errors.mjs';
import { json, k3sOf, objectOf, prefixOf, reachable, said } from './k3s.mjs';
import type { K3sDeploy } from './k3s.mjs';
import { shellQuote, withRunner } from './remote.mjs';
import type { ActionResult, Runner, RunnerDeps, SshOptions } from './remote.mjs';
import { hasSeedEntries, seedStep } from './seeds.mjs';
import type { SeedStepInput } from './seeds.mjs';
import { standardPins } from './standard-gate.mjs';

/** How long the seed pod lives at most: its own deadline, which ends it when the process that made it is gone. */
const POD_SECONDS = 3600;
const POD_READY_SECONDS = 180;
/** The label of a seed pod: the release it seeds. */
const SEED_LABEL = 'starci.org/seed';

/** What a spec replaces of the step: the reader and the verifier of a pinned standard. */
export type SeedSeams = Pick<SeedStepInput, 'standards' | 'standardReader'>;

/**
 * What a k3s environment says of its seeds: `declared` when `deploy.k3s.seed` names the two workloads; `none` when nothing is to load; `undeclared` when
 * only seed entries exist (an app may still apply them by a Job of its chart: said, never silently skipped). A pinned standard without the declaration is
 * refused before anything is deployed, since the release would come up without its content.
 */
export function seedState(config: K3sDeploy): { state: 'declared'; seed: K3sSeed } | { state: 'none' | 'undeclared' } {
  if (!hasSeedEntries(config.repoRoot, config.env)) return { state: 'none' };
  if (config.k3s.seed) return { state: 'declared', seed: config.k3s.seed };
  const pins = standardPins(config.repoRoot, config.env);
  if (pins.length === 0) return { state: 'undeclared' };
  throw refusal('STACK_K3S_SEED_UNDECLARED', `${config.env} loads the pinned standard ${pins.map((pin) => pin.set).join(', ')}, and nothing says how the deploy reaches its database and its app commands: declare deploy.k3s.seed: {cronJob: <a CronJob of the chart that runs the cli image>, database: <the database StatefulSet>}`);
}

/** What a deploy without the declaration says of the seed entries it does not apply. */
export const UNDECLARED_SEED = 'seed: NOT applied: the seed entries of this environment need deploy.k3s.seed: {cronJob, database}; without it they are applied only if a Job of the chart does';

/** `kubectl exec` into `target`, the argv quoted, the input on stdin. */
function execIn(run: Runner, config: K3sDeploy, target: string, argv: readonly string[], input?: string): RunResult {
  const command = `${prefixOf(config.k3s)}kubectl exec ${input === undefined ? '' : '-i '}--namespace ${shellQuote(config.k3s.namespace)} ${shellQuote(target)} -- ${argv.map(shellQuote).join(' ')}`;
  return run(command, input === undefined ? {} : { input });
}

/** The database of the environment: psql in its pod, the role, database and password the pod's own. */
export function seedDatabase(run: Runner, config: K3sDeploy, seed: K3sSeed): DbTarget {
  return ownExecTarget(`statefulset/${seed.database}`, (argv, input) => execIn(run, config, `statefulset/${seed.database}`, argv, input));
}

/**
 * The seed pod: the pod template of the CronJob (its image, environment, volumes, security context and labels), its container asleep for `POD_SECONDS`
 * instead of running the job, never restarted, with the memory `deploy.k3s.seed.memory` when it is declared. Exported for the spec.
 */
export function seedPod(config: K3sDeploy, seed: K3sSeed, cronJob: unknown, name: string): Record<string, unknown> {
  const template = objectOf(objectOf(objectOf(objectOf(objectOf(cronJob).spec).jobTemplate).spec).template);
  const spec = objectOf(template.spec);
  const containers: unknown[] = Array.isArray(spec.containers) ? spec.containers : [];
  if (containers.length !== 1) throw failure('STACK_K3S_SEED_POD', `the CronJob ${seed.cronJob} runs ${containers.length} containers: the seed pod copies a CronJob of one container`);
  const { args: _args, livenessProbe: _live, readinessProbe: _ready, startupProbe: _startup, lifecycle: _life, ...container } = objectOf(containers[0]);
  const resources = objectOf(container.resources);
  const memory = seed.memory === null ? {} : { resources: { ...resources, limits: { ...objectOf(resources.limits), memory: seed.memory } } };
  return {
    apiVersion: 'v1', kind: 'Pod',
    metadata: {
      name, namespace: config.k3s.namespace,
      labels: { ...objectOf(objectOf(template.metadata).labels), 'app.kubernetes.io/managed-by': 'starci', [SEED_LABEL]: config.k3s.release },
      ...(objectOf(template.metadata).annotations ? { annotations: objectOf(template.metadata).annotations } : {}),
    },
    spec: { ...spec, restartPolicy: 'Never', activeDeadlineSeconds: POD_SECONDS, terminationGracePeriodSeconds: 1, containers: [{ ...container, command: ['sleep', String(POD_SECONDS)], ...memory }] },
  };
}

/** Makes the seed pod and waits until it runs; answers its name. The manifest goes to kubectl on stdin and is never printed. */
function openPod(run: Runner, config: K3sDeploy, seed: K3sSeed, name: string): void {
  const tool = prefixOf(config.k3s);
  const ns = shellQuote(config.k3s.namespace);
  const read = run(`${tool}kubectl get cronjob ${shellQuote(seed.cronJob)} --namespace ${ns} -o json`);
  if (read.status !== 0) throw failure('STACK_K3S_SEED_POD', `the CronJob ${seed.cronJob} of deploy.k3s.seed cannot be read in ${config.k3s.namespace}: ${said({ stdout: '', stderr: read.stderr })}`);
  // A pod a dead run left behind ended by its deadline; only such ended ones are removed, never one that still seeds.
  run(`${tool}kubectl delete pod --namespace ${ns} -l ${shellQuote(`${SEED_LABEL}=${config.k3s.release}`)} --field-selector=status.phase=Failed --ignore-not-found --wait=false`);
  const made = run(`${tool}kubectl create -f -`, { input: JSON.stringify(seedPod(config, seed, json(read.stdout), name)) });
  if (made.status !== 0) throw failure('STACK_K3S_SEED_POD', `the seed pod could not be created from the CronJob ${seed.cronJob}: ${said(made)}`);
  const ready = run(`${tool}kubectl wait --namespace ${ns} --for=condition=Ready ${shellQuote(`pod/${name}`)} --timeout=${POD_READY_SECONDS}s`);
  if (ready.status !== 0) throw failure('STACK_K3S_SEED_POD', `the seed pod ${name} did not start within ${POD_READY_SECONDS}s: ${said(ready)}`);
}

/** The seed step over an open runner: the receipts in the database pod, each app command in the seed pod, which is gone when this returns. */
export async function seedOn(ctx: StackContext, config: K3sDeploy, seed: K3sSeed, run: Runner, options: { execute: boolean; seams?: SeedSeams | undefined }): Promise<ActionResult> {
  const name = `starci-seed-${(ctx.now?.() ?? Date.now()).toString(36)}`;
  let opened = false;
  const command = (argv: readonly string[], input: string): RunResult => {
    // Marked before it is made: a pod whose start failed is removed as well.
    if (!opened) { opened = true; openPod(run, config, seed, name); }
    return execIn(run, config, `pod/${name}`, argv, input);
  };
  try {
    return await seedStep({ ctx, repoRoot: config.repoRoot, env: config.env, target: seedDatabase(run, config, seed), execute: options.execute, command, confirm: true, ...options.seams });
  } finally {
    if (opened) run(`${prefixOf(config.k3s)}kubectl delete pod ${shellQuote(name)} --namespace ${shellQuote(config.k3s.namespace)} --ignore-not-found --wait=false`);
  }
}

/** The seed step of a deploy as one check: a failure is told, with its code, and leaves no receipt, so the next deploy seeds again. */
export async function seedAfterUpgrade(ctx: StackContext, config: K3sDeploy, run: Runner, seams?: SeedSeams): Promise<{ lines: string[]; ok: boolean; detail: string } | null> {
  const found = seedState(config);
  if (found.state === 'none') return null;
  if (found.state !== 'declared') return { ok: true, detail: 'not declared', lines: [UNDECLARED_SEED] };
  try {
    const done = await seedOn(ctx, config, found.seed, run, { execute: true, seams });
    return { ok: done.ok, detail: done.ok ? 'every entry applied or kept by its receipt' : 'the seed step failed', lines: done.lines };
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    const message = (error as Error).message;
    return { ok: false, lines: [], detail: typeof code === 'string' && !message.startsWith(code) ? `${code}: ${message}` : message };
  }
}

export interface SeedOptions extends SshOptions { execute?: boolean | undefined }

/** `stack seed`: the seed step alone. The dry run reads the receipts on the server and plans; it makes no pod and writes nothing. */
export async function seedK3s(ctx: StackContext, config: DeployConfig, options: SeedOptions = {}, deps: RunnerDeps & { seams?: SeedSeams } = {}): Promise<ActionResult> {
  const k3s = reachable(k3sOf(config), 'seed');
  const found = seedState(k3s);
  if (found.state === 'none') return { ok: true, lines: [`seed: ${config.env} declares no seed entry and loads no pinned standard`], data: { applied: [], entries: 0 } };
  if (found.state !== 'declared') throw refusal('STACK_K3S_SEED_UNDECLARED', UNDECLARED_SEED);
  const { seed } = found;
  const execute = options.execute === true;
  return withRunner(ctx, config, options, deps, async (run, notes): Promise<ActionResult> => {
    const done = await seedOn(ctx, k3s, seed, run, { execute, seams: deps.seams });
    return { ...done, lines: [...notes, ...done.lines, ...(execute ? [] : ['dry run: only the receipts were read; add --execute'])] };
  });
}
