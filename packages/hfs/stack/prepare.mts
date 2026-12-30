// prepare.mts - `starci app stack prepare`: its dry run is the read-only check of the Swarm manager (doctorHost), --execute adds the missing external
// volumes and the ONE-TIME, owner-approved `docker swarm init`. Every docker call runs ON the manager through the ssh runner (remote.mts), so the
// same code serves CI and the owner's machine. Lines are `ok    text` / `FAIL  text`; a failing check makes the result not ok but all checks run.
// An environment that declares `deploy.renamedFrom` (contexts/project/data/rename-declaration.yaml) is checked on both sides: each new volume of the map and the old volume it is copied
// from, the old stack's services and how many still run, and the old releases base with its last accepted release (the rollback target of the adoption).
import fs from 'node:fs';
import { backupBase, backupWords, readFolder, releasesBase } from './backup-folder.mjs';
import type { DeployConfig } from './config.mjs';
import { firstLine, lines as splitLines } from './context.mjs';
import type { Report, Spawn, StackContext } from './context.mjs';
import { RELEASE_ID } from './digest.mjs';
import { approvalMissing, refusal } from './errors.mjs';
import { installAge } from './age-install.mjs';
import { backupFolder } from './manager-backup.mjs';
import { describeClash, edgeCollisions } from './edge-alias.mjs';
import { checkLiveRestore, fixLiveRestore } from './live-restore.mjs';
import type { LiveRestoreOutcome } from './live-restore.mjs';
import { releasePointerScript, remoteDocker, shellQuote, withRunner } from './remote.mjs';
import type { ActionResult, Runner, RunnerDeps } from './remote.mjs';

/** What `prepare` takes. */
export interface PrepareOptions {
  execute?: boolean;
  initSwarm?: boolean;
  fixLiveRestore?: boolean;
  ownerApproved?: boolean;
  sshCmd?: string | null;
}

/** The collected checks of one verb: a mark per line and the verdict. */
interface ReportBook extends Report {
  failed(): boolean;
  lines(): string[];
  checks(): { ok: boolean; text: string }[];
}

/** The `current` and `previous` release pointers (null for an absent link). */
export interface ReleasePointers { current: string | null; previous: string | null }

const MIN_FREE_GB = 10;
const ADDRESS = /^[0-9a-zA-Z.:-]+$/u;
const SWARM_FORMAT = '{{.Swarm.LocalNodeState}} {{.Swarm.ControlAvailable}}';
const OK = 'ok    ';
const BAD = 'FAIL  ';

function newReport(): ReportBook {
  const entries: { mark: string; text: string }[] = [];
  const add = (mark: string) => (text: string): void => { entries.push({ mark, text }); };
  return {
    ok: add(OK),
    bad: add(BAD),
    note: add(''),
    failed: () => entries.some((entry) => entry.mark === BAD),
    lines: () => entries.map((entry) => `${entry.mark}${entry.text}`),
    checks: () => entries.filter((entry) => entry.mark !== '').map((entry) => ({ ok: entry.mark === OK, text: entry.text })),
  };
}

function swarmInfo(run: Runner): { reachable: boolean; active: boolean; state: string | undefined; manager: string | undefined } {
  const result = remoteDocker(run, ['info', '--format', SWARM_FORMAT]);
  const text = result.stdout.trim();
  return { reachable: result.status === 0, active: text === 'active true', state: text.split(' ')[0], manager: text.split(' ')[1] };
}

const dockerText = (run: Runner, args: string[]): string => remoteDocker(run, args).stdout.trim();

function checkDaemon(run: Runner, report: Report): boolean {
  if (!swarmInfo(run).reachable) {
    report.bad('docker daemon not reachable');
    return false;
  }
  report.ok(`docker daemon reachable (${dockerText(run, ['version', '--format', '{{.Server.Version}}'])})`);
  return true;
}

function checkPlatform(run: Runner, report: Report): void {
  const platform = dockerText(run, ['info', '--format', '{{.OSType}}/{{.Architecture}}']);
  if (platform === 'linux/x86_64') report.ok('linux/x86_64');
  else report.bad(`unsupported platform ${platform}`);
}

function checkSwarm(run: Runner, report: Report): void {
  const info = swarmInfo(run);
  if (info.active) report.ok('swarm active, this node is a manager');
  else report.bad(`swarm is '${info.state}' (manager: ${info.manager}): the owner approves "starci app stack prepare --env <env> --init-swarm --owner-approved --execute" once`);
}

function checkNodes(run: Runner, report: Report): void {
  const count = splitLines(remoteDocker(run, ['node', 'ls', '-q']).stdout).length;
  if (count <= 1) report.ok('single-manager swarm');
  else report.ok(`swarm has ${count} nodes: review quorum and placement before relying on it`);
}

const volumeExists = (run: Runner, volume: string): boolean => remoteDocker(run, ['volume', 'inspect', volume]).status === 0;

function checkVolumes(run: Runner, report: Report, config: DeployConfig): void {
  for (const volume of config.volumes) {
    if (volumeExists(run, volume)) report.ok(`volume ${volume}`);
    else report.bad(`volume ${volume} missing (prepare creates it)`);
  }
}

function checkDisk(run: Runner, report: Report): void {
  const result = run('target=/var/lib/docker; [ -d "$target" ] || target=/; echo "$target"; df -Pk "$target"');
  const [target, , row = ''] = splitLines(result.stdout);
  const availableKb = Number(row.trim().split(/\s+/u)[3]);
  if (result.status !== 0 || !Number.isFinite(availableKb)) {
    report.bad('disk: cannot read the free space');
    return;
  }
  const gigabytes = Math.floor(availableKb / 1_048_576);
  if (gigabytes >= MIN_FREE_GB) report.ok(`disk: ${gigabytes} GB free under ${target}`);
  else report.bad(`disk: only ${gigabytes} GB free under ${target}`);
}

function directoryState(run: Runner, config: DeployConfig): string {
  const quoted = shellQuote(releasesBase(config));
  return run(`if [ ! -d ${quoted} ]; then echo missing; elif [ ! -w ${quoted} ]; then echo readonly; else echo writable; fi`).stdout.trim();
}

function checkReleasesDirectory(run: Runner, report: Report, config: DeployConfig): void {
  const base = releasesBase(config);
  const state = directoryState(run, config);
  if (state === 'writable') report.ok(`releases directory ${base} is writable`);
  else if (state === 'readonly') report.bad(`releases directory ${base} is not writable by the deploy user`);
  else report.bad(`releases directory ${base} is missing (create it once, owned by the deploy user)`);
}

/** The folders a deploy and `backup` write to on the manager: the unit's backups, its database backups under them, and the ingress stores. */
const backupDirectories = (config: DeployConfig): string[] => [...new Set([backupBase(config), backupFolder(config), config.ingress?.backup?.dir].filter((dir): dir is string => typeof dir === 'string'))];

/** Each backup folder takes a file, or can still be made, by the deploy user, and age is there: what a migration's backup needs, said before a deploy. */
function checkBackupFolders(run: Runner, report: Report, config: DeployConfig): void {
  let noAge = '';
  for (const dir of backupDirectories(config)) {
    const read = readFolder(run, dir);
    if (!read) report.bad(`backup folder ${dir}: cannot be read on the manager`);
    else if (read.state === 'ready') report.ok(`backup folder ${dir} takes a file of the user ${read.user}`);
    else if (read.state === 'absent') report.ok(`backup folder ${dir} is not there yet; the user ${read.user} can make it`);
    else report.bad(backupWords(read.state, { dir, user: read.user, env: config.env }));
    if (read && !read.age) noAge = backupWords('no-age', { dir, user: read.user, env: config.env });
  }
  if (noAge) report.bad(noAge);
}

/**
 * Both sides of a renamed stack: the new volumes (prepare creates them) and the old ones they are copied from (they must exist until the hold ends), the old
 * stack's services (running is a note: it runs until its standby in the window), and the old releases base, whose last accepted release is the rollback target.
 */
function checkRenamedFrom(run: Runner, report: Report, config: DeployConfig): void {
  const from = config.renamedFrom;
  if (!from) return;
  for (const [next, old] of Object.entries(from.volumes)) {
    if (volumeExists(run, old)) report.ok(`renamedFrom: old volume ${old} exists (copied into ${next} by stack volume copy)`);
    else report.bad(`renamedFrom: old volume ${old} is missing: there is nothing to copy into ${next}`);
    if (volumeExists(run, next)) report.ok(`renamedFrom: new volume ${next} exists`);
    else report.note(`renamedFrom: new volume ${next} is missing (prepare --execute creates it empty)`);
  }
  const services = remoteDocker(run, ['service', 'ls', '--filter', `label=com.docker.stack.namespace=${from.stack}`, '--format', '{{.Name}} {{.Replicas}}']);
  if (services.status !== 0) report.bad(`renamedFrom: cannot list the services of the old stack ${from.stack}`);
  else {
    const rows = splitLines(services.stdout);
    const running = rows.filter((row) => !/ 0\/0(?:\s|$)/u.test(row));
    if (rows.length === 0) report.note(`renamedFrom: the old stack ${from.stack} has no service on this swarm`);
    else if (running.length === 0) report.ok(`renamedFrom: the old stack ${from.stack} runs nothing (${rows.length} service(s) in standby)`);
    else report.note(`renamedFrom: the old stack ${from.stack} still runs ${running.length} of ${rows.length} service(s); stack standby --env ${config.env} --renamed-from --execute stops it in the window`);
  }
  const base = shellQuote(from.releasesBase);
  const pointer = run(releasePointerScript(base, 'current'));
  const current = pointer.stdout.trim();
  if (pointer.status !== 0) report.bad(`renamedFrom: the old releases base ${from.releasesBase} cannot be read: ${firstLine(pointer.stderr)}`);
  else if (RELEASE_ID.test(current)) report.ok(`renamedFrom: the old stack ${from.stack} last accepted release ${current} (the rollback target of the adopted release)`);
  else report.bad(`renamedFrom: the old releases base ${from.releasesBase} names no accepted release: an adopted release would have no rollback target`);
}

/** The checks both verbs share; false when the daemon cannot be reached (nothing else can be judged). */
function baseChecks(run: Runner, report: Report, config: DeployConfig): boolean {
  if (!checkDaemon(run, report)) return false;
  checkLiveRestore(run, report);
  checkPlatform(run, report);
  checkSwarm(run, report);
  checkNodes(run, report);
  checkVolumes(run, report, config);
  checkDisk(run, report);
  checkReleasesDirectory(run, report, config);
  checkBackupFolders(run, report, config);
  checkRenamedFrom(run, report, config);
  return true;
}

function advertiseArguments(ctx: StackContext): string[] {
  const address = ctx.env.STARCI_ADVERTISE_ADDR;
  if (!address) return [];
  if (!ADDRESS.test(address)) throw refusal('STACK_SWARM_ADVERTISE_ADDR', `STARCI_ADVERTISE_ADDR must match ${ADDRESS}`);
  const listen = ctx.env.STARCI_SWARM_LISTEN_ADDR ?? '127.0.0.1:2377';
  if (!ADDRESS.test(listen)) throw refusal('STACK_SWARM_LISTEN_ADDR', `STARCI_SWARM_LISTEN_ADDR must match ${ADDRESS}`);
  // the control port stays on loopback unless the owner widens it: a single manager needs no inbound swarm port
  return ['--advertise-addr', address, '--listen-addr', listen];
}

function initSwarm(run: Runner, report: Report, { execute, advertise }: { execute: boolean; advertise: string[] }): boolean {
  if (swarmInfo(run).active) {
    report.note('swarm already active: nothing to initialize (never re-initialized)');
    return false;
  }
  if (!execute) {
    report.note('dry run: would run docker swarm init (needs --execute and --owner-approved)');
    return false;
  }
  const result = remoteDocker(run, ['swarm', 'init', ...advertise]);
  if (result.status !== 0) {
    report.bad(`docker swarm init failed: ${firstLine(result.stderr)}`);
    return false;
  }
  report.note('SWARM INITIALIZED. Record the node id; back up /var/lib/docker/swarm (docker swarm unlock-key if autolock is enabled later).');
  return true;
}

function createVolumes(run: Runner, report: Report, config: DeployConfig, execute: boolean): string[] {
  const created: string[] = [];
  for (const volume of config.volumes.filter((name) => !volumeExists(run, name))) {
    if (!execute) {
      report.note(`dry run: would create volume ${volume}`);
      continue;
    }
    const result = remoteDocker(run, ['volume', 'create', volume]);
    if (result.status === 0) {
      report.note(`created volume ${volume}`);
      created.push(volume);
    } else report.bad(`cannot create volume ${volume}: ${firstLine(result.stderr)}`);
  }
  return created;
}

/** Creates one directory of the unit (mode 750, owned by the deploy user): as the user first, with passwordless sudo when the parent is not theirs. */
function ensureDirectory(run: Runner, report: Report, dir: string): void {
  const quoted = shellQuote(dir);
  if (run(`test -d ${quoted}`).status === 0) return;
  const made = run(`install -d -m 750 ${quoted} || sudo -n install -d -o "$(id -un)" -m 750 ${quoted}`);
  if (made.status === 0) report.note(`created ${dir} (mode 750, owned by the deploy user)`);
  else report.bad(`cannot create ${dir}: ${firstLine(made.stderr)} (declare deploy.backup.dir under the releases base, or create it once with sudo)`);
}

/** Creates the releases directory and installs age (the backup encryptor) once, with passwordless sudo when the host allows it. */
function ensureTools(run: Runner, report: Report, config: DeployConfig): void {
  const base = releasesBase(config);
  const quoted = shellQuote(base);
  if (directoryState(run, config) === 'missing') {
    const made = run(`sudo -n mkdir -p ${quoted} && sudo -n chown "$(id -un)" ${quoted}`);
    if (made.status === 0) report.note(`created ${base} owned by the deploy user`);
    else report.bad(`cannot create ${base}: ${firstLine(made.stderr)} (needs passwordless sudo once, or create it by hand)`);
  }
  for (const dir of [`${base}/releases`, ...backupDirectories(config)]) ensureDirectory(run, report, dir);
  installAge(run, report);
}

/** prepare: read-only checks; with execute also the missing volumes and (initSwarm, approved) the one-time swarm init. */
export async function prepareHost(ctx: StackContext, config: DeployConfig, { execute = false, initSwarm: wantInit = false, fixLiveRestore: wantFix = false, ownerApproved = false, sshCmd = null }: PrepareOptions = {}, deps: RunnerDeps = {}): Promise<ActionResult> {
  if (wantInit && execute && !ownerApproved && ctx.env.STARCI_SWARM_INIT_APPROVED !== '1') {
    throw approvalMissing('STACK_SWARM_INIT_UNAPPROVED', 'docker swarm init is an owner-approved effect; pass --owner-approved (or set STARCI_SWARM_INIT_APPROVED=1) after the owner said yes');
  }
  // The dry run is the read-only check of the manager (doctorHost): its lines, data and exit code. Only a dry run that asks
  // to preview an effect (--init-swarm, --fix-live-restore) keeps the plan lines of that effect.
  if (!execute && !wantInit && !wantFix) return doctorHost(ctx, config, { sshCmd }, deps);
  const advertise = wantInit ? advertiseArguments(ctx) : [];
  return withRunner(ctx, config, { sshCmd }, deps, async (run, notes): Promise<ActionResult> => {
    const report = newReport();
    notes.forEach(report.note);
    const data: { created: string[]; swarmInitialized: boolean; liveRestore?: LiveRestoreOutcome } = { created: [], swarmInitialized: false };
    if (swarmInfo(run).reachable) {
      if (wantFix) data.liveRestore = await fixLiveRestore(ctx, run, report, { execute, ownerApproved, config });
      if (wantInit) data.swarmInitialized = initSwarm(run, report, { execute, advertise });
      data.created = createVolumes(run, report, config, execute);
      if (execute) ensureTools(run, report, config);
    }
    baseChecks(run, report, config);
    return { ok: !report.failed(), lines: report.lines(), data: { ...data, checks: report.checks() } };
  });
}

function checkServices(run: Runner, report: Report, config: DeployConfig): number {
  const result = remoteDocker(run, ['service', 'ls', '--filter', `label=com.docker.stack.namespace=${config.stack}`, '--format', '{{.Name}} {{.Replicas}} {{.Image}}']);
  if (result.status !== 0) {
    report.bad(`cannot list the services of stack ${config.stack}`);
    return 0;
  }
  const services = splitLines(result.stdout);
  report.ok(`services of stack ${config.stack}: ${services.length}`);
  for (const service of services) report.note(`      ${service}`);
  return services.length;
}

function managedCount(run: Runner, kind: string, stack: string): number {
  return splitLines(remoteDocker(run, [kind, 'ls', '--filter', `label=${stack}.managed=true`, '-q']).stdout).length;
}

/** The release pointers (`current`, `previous`) of the stack's releases directory: {current, previous} (null for an absent link); an unreadable pointer is reported bad, never read as absent. */
export function checkPointers(run: Runner, report: Report, config: DeployConfig): ReleasePointers {
  const base = shellQuote(releasesBase(config));
  const pointers = {} as ReleasePointers; // both pointers are set by the loop below
  for (const pointer of ['current', 'previous'] as const) {
    const answer = run(releasePointerScript(base, pointer));
    if (answer.status !== 0) {
      report.bad(`release ${pointer} could not be read: ${firstLine(answer.stderr)}`);
      pointers[pointer] = null;
      continue;
    }
    const value = answer.stdout.trim();
    pointers[pointer] = value === '' ? null : value;
    if (value === '') report.ok(`release ${pointer}: none`);
    else if (RELEASE_ID.test(value)) report.ok(`release ${pointer}: ${value}`);
    else report.bad(`release ${pointer} names an unexpected value`);
  }
  return pointers;
}

/** The docker CLI of edge-alias.mts over this verb's ssh runner: prepare is the owner's verb and reaches docker as its other checks do. */
const dockerOverRunner = (run: Runner): Pick<StackContext, 'spawn'> => ({ spawn: ((_command: string, args: readonly string[]) => remoteDocker(run, [...args])) as Spawn });

/** The short service names of the stack source against the names the external (edge) networks already resolve (STACK_DEPLOY_ALIAS_SHARED at deploy). */
async function checkEdgeNames(run: Runner, report: Report, config: DeployConfig): Promise<void> {
  if (!config.stackFile) return;
  let found: Awaited<ReturnType<typeof edgeCollisions>>;
  try {
    found = await edgeCollisions(dockerOverRunner(run), config, fs.readFileSync(config.stackFile, 'utf8'));
  } catch (error) {
    report.bad(`edge networks: ${(error as Error).message}`);
    return;
  }
  for (const clash of found.clashes) report.bad(`STACK_DEPLOY_ALIAS_SHARED: ${describeClash(clash)}`);
  if (found.clashes.length === 0) report.ok(`edge networks (${found.networks.length}): no short service name is resolved by another tenant`);
}

/** The dry run of prepare: the prepare checks plus services, managed secrets and configs and the release pointers. Changes nothing: the file tried in a backup folder is removed at once. */
export async function doctorHost(ctx: StackContext, config: DeployConfig, { sshCmd = null }: { sshCmd?: string | null } = {}, deps: RunnerDeps = {}): Promise<ActionResult> {
  return withRunner(ctx, config, { sshCmd }, deps, async (run, notes): Promise<ActionResult> => {
    const report = newReport();
    notes.forEach(report.note);
    const data: { services: number; secrets: number; configs: number; releases: ReleasePointers } = { services: 0, secrets: 0, configs: 0, releases: { current: null, previous: null } };
    if (baseChecks(run, report, config)) {
      data.services = checkServices(run, report, config);
      data.secrets = managedCount(run, 'secret', config.stack);
      data.configs = managedCount(run, 'config', config.stack);
      report.ok(`managed secrets: ${data.secrets}, configs: ${data.configs}`);
      data.releases = checkPointers(run, report, config);
      await checkEdgeNames(run, report, config);
    }
    return { ok: !report.failed(), lines: report.lines(), data: { ...data, checks: report.checks() } };
  });
}
