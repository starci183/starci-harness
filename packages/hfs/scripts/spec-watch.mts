// spec-watch.mts - the spec run's watch over its spec processes. `--test-timeout` judges the tests inside a process, so a process that does not end is waited for without
// a limit and without a name. Each spec process writes its start and its end to the run's ledger (.github/scripts/spec-end.mts); the watch reads it, and a process
// past its limit, or still there after it wrote its end, is named (SPEC_HUNG), with what its threads wait for on Linux, and ended with its children. Only a process
// that is still a child of this run's `node --test` and was born before it wrote its start is ended: a process id is handed out again.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { isHeavy } from './shard.mjs';

/** A light spec file takes under 5 s in CI (contexts/update/rule/proof.yaml). */
const LIGHT_LIMIT_MS = 5 * 60_000;
/** A heavy one runs real builds and test runs: 15 minutes on Linux. Windows starts each of their git and node processes far slower, and four of the door mold specs
 * run side by side there were still at work after 15 minutes, so it has an hour. */
const HEAVY_LIMIT_MS = { linux: 15 * 60_000, win32: 60 * 60_000 };
/** How long a process may stay after it wrote its end. */
const LINGER_MS = 60_000;
/** How often the ledger is read. */
const WATCH_MS = 5_000;
/** A process's start as the system tells it is to the second on Linux (the boot time it is counted from). */
const BIRTH_SLACK_MS = 2_000;

/** One spec process as the ledger tells of it: times in ms of the epoch. */
export interface SpecRecord { readonly pid: number; readonly file: string; readonly started: number; ended?: number }
export interface Limits { readonly light: number; readonly heavy: number; readonly linger: number; readonly watch: number }

const positive = (text: string | undefined): number | undefined => (Number.isInteger(Number(text)) && Number(text) > 0 ? Number(text) : undefined);

/**
 * The limits of a run. A file's limit is never below a test timeout the caller set (STARCI_TEST_TIMEOUT_MS): a test may take that long.
 * STARCI_SPEC_LIMIT_MS, STARCI_SPEC_LINGER_MS and STARCI_SPEC_WATCH_MS set them outright, for the watch's own specs.
 */
export const limitsOf = (env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): Limits => {
  const fixed = positive(env['STARCI_SPEC_LIMIT_MS']);
  const test = positive(env['STARCI_TEST_TIMEOUT_MS']) ?? 0;
  return {
    light: fixed ?? Math.max(LIGHT_LIMIT_MS, test),
    heavy: fixed ?? Math.max(HEAVY_LIMIT_MS[platform === 'win32' ? 'win32' : 'linux'], test),
    linger: positive(env['STARCI_SPEC_LINGER_MS']) ?? LINGER_MS,
    watch: positive(env['STARCI_SPEC_WATCH_MS']) ?? WATCH_MS,
  };
};

/** The spec processes of a ledger, in the order they started. A line still being written is left for the next reading. */
export const recordsOf = (ledger: string): SpecRecord[] => {
  const records: SpecRecord[] = [];
  for (const line of ledger.split('\n').slice(0, -1)) {
    const { at, pid, file, time } = JSON.parse(line) as { at: 'start' | 'end'; pid: number; file: string; time: number };
    if (at === 'start') records.push({ pid, file, started: time });
    else {
      const record = records.findLast((each) => each.pid === pid);
      if (record) record.ended = time;
    }
  }
  return records;
};

/** Whether a process that is still there has been there too long. */
export const isHung = (record: SpecRecord, now: number, limits: Limits): boolean =>
  record.ended === undefined ? now - record.started > (isHeavy(record.file) ? limits.heavy : limits.light) : now - record.ended > limits.linger;

/** A process of the machine; `born` in ms of the epoch. */
export interface Proc { readonly parent: number; readonly born: number; readonly name: string }

/** The processes of `table` below `pid`, each born after its parent: on Windows a process keeps the id of a parent long gone, which another process may have now. */
export const descendantsOf = (table: ReadonlyMap<number, Proc>, pid: number): number[] => {
  const found = [pid];
  for (const parent of found) {
    const born = table.get(parent)?.born ?? 0;
    for (const [child, proc] of table) if (proc.parent === parent && proc.born >= born && !found.includes(child)) found.push(child);
  }
  return found.slice(1);
};

const read = (file: string): string | undefined => {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
};

/** Linux: /proc/<pid>/stat, whose fields after the `(name)` are state, parent, ... and, 20th, the start in hundredths of a second since boot. A zombie is gone. */
const linuxTable = (): Map<number, Proc> => {
  const boot = Number(/^btime (\d+)$/mu.exec(read('/proc/stat') ?? '')?.[1]) * 1000;
  const table = new Map<number, Proc>();
  for (const entry of readdirSync('/proc')) {
    const stat = /^\d+$/u.test(entry) ? read(`/proc/${entry}/stat`) : undefined;
    if (stat === undefined) continue;
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    if (fields[0] !== 'Z') table.set(Number(entry), { parent: Number(fields[1]), born: boot + Number(fields[19]) * 10, name: stat.slice(stat.indexOf('(') + 1, stat.lastIndexOf(')')) });
  }
  return table;
};

/** Windows: the .NET ticks of 1970-01-01, ten thousand a millisecond. */
const EPOCH_TICKS = 621_355_968_000_000_000;
const WINDOWS_LIST = 'Get-CimInstance Win32_Process | Where-Object CreationDate | ForEach-Object { "{0} {1} {2} {3}" -f $_.ProcessId, $_.ParentProcessId, $_.CreationDate.ToUniversalTime().Ticks, $_.Name }';

const windowsTable = (): Map<number, Proc> => {
  const listed = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_LIST], { encoding: 'utf8', timeout: 60_000, windowsHide: true });
  const rows = [...(listed.stdout ?? '').matchAll(/^(\d+) (\d+) (\d+) (.*?)\r?$/gmu)];
  return new Map(rows.map(([, pid, parent, ticks, name]) => [Number(pid), { parent: Number(parent), born: (Number(ticks) - EPOCH_TICKS) / 10_000, name: name ?? '' }]));
};

const processTable = (): Map<number, Proc> => (process.platform === 'win32' ? windowsTable() : linuxTable());

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
};

/** What each thread of a process waits for, as far as this user may read it; only Linux tells. */
const threadsOf = (pid: number): string[] => {
  const tasks = `/proc/${String(pid)}/task`;
  if (!existsSync(tasks)) return ['  threads: this system does not tell what a thread waits for'];
  return readdirSync(tasks).flatMap((tid) => {
    const status = read(`${tasks}/${tid}/status`) ?? '';
    const field = (name: string): string => new RegExp(`^${name}:\\s*(.*)$`, 'mu').exec(status)?.[1] ?? '?';
    const stack = read(`${tasks}/${tid}/stack`);
    return [
      `  thread ${tid} ${field('Name')}: ${field('State')}, wchan ${read(`${tasks}/${tid}/wchan`) ?? 'unreadable'}`,
      ...(stack === undefined ? ['    stack unreadable'] : stack.trimEnd().split('\n').map((line) => `    ${line}`)),
    ];
  });
};

const kill = (pid: number): void => {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // It ended by itself.
  }
};

const seconds = (ms: number): string => `${String(Math.round(ms / 1000))} s`;

/** Watches the spec processes of `runner`, the `node --test` process that writes to `ledger`, until `stop`, which answers how many it had to end. */
export const watchSpecs = (ledger: string, runner: number, limits: Limits): { readonly stop: () => number } => {
  /** The processes that are gone, or were ended: `<pid> <started>`. */
  const settled = new Set<string>();
  let hung = 0;
  const look = (): void => {
    const now = Date.now();
    // The latest record of a process id is the one that may still run.
    const latest = new Map(recordsOf(existsSync(ledger) ? readFileSync(ledger, 'utf8') : '').map((record) => [record.pid, record]));
    const late: { readonly key: string; readonly record: SpecRecord }[] = [];
    for (const record of latest.values()) {
      const key = `${String(record.pid)} ${String(record.started)}`;
      if (settled.has(key)) continue;
      if (!alive(record.pid)) settled.add(key);
      else if (isHung(record, now, limits)) late.push({ key, record });
    }
    if (late.length === 0) return;
    const table = processTable();
    if (table.size === 0) {
      process.stderr.write('spec-watch: the processes of this machine cannot be listed, so none is ended\n');
      return;
    }
    for (const { key, record } of late) {
      settled.add(key);
      const proc = table.get(record.pid);
      if (proc?.parent !== runner || proc.born > record.started + BIRTH_SLACK_MS) continue;
      const below = descendantsOf(table, record.pid);
      const how = record.ended === undefined ? `${seconds(now - record.started)} after it started, its end not written` : `${seconds(now - record.ended)} after it wrote its end`;
      const children = below.length === 0 ? [] : [`  children: ${below.map((pid) => `${String(pid)} ${table.get(pid)?.name ?? '?'}`).join(', ')}`];
      process.stderr.write(`${[`SPEC_HUNG ${record.file}: pid ${String(record.pid)} still runs ${how}; it is ended, with its children`, ...children, ...threadsOf(record.pid)].join('\n')}\n`);
      for (const pid of [record.pid, ...below]) kill(pid);
      hung += 1;
    }
  };
  const timer = setInterval(look, limits.watch);
  return {
    stop: () => {
      clearInterval(timer);
      return hung;
    },
  };
};
