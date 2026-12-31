// spec-store.mts - what the unit specs keep: one file for each spec that passed, with its coverage in a compact form and everything its run rested on
// (contexts/work/lane.md). The files lie on this computer, outside git, in one folder shared by the worktrees of a repository. Nobody commits them and CI neither
// reads nor writes them. A file is complete in itself, is written once by a temporary file and a rename, and is named by its keys, so runs side by side need no
// lock and a killed run keeps what it judged. A file that does not read is no answer: the spec runs.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { git } from './git.mjs';
import { toolCacheHome } from './run-log.mjs';
import type { ToolReads } from './package-closure.mjs';
import type { JsonValue } from './types.mjs';

/** Where the unit specs keep their records on this computer: change this one line to move them. */
export const specStoreFolder = (root: string, env: NodeJS.ProcessEnv = process.env): string => path.join(toolCacheHome(env), repositoryId(root), 'unit-specs');

/** How long a record that no run used stays, in ms. */
export const UNUSED_MS = 14 * 24 * 60 * 60 * 1000;
/** How old the time of a record may be before a run that uses it sets it anew: a run touches a file at most once a day. */
const TOUCH_MS = 24 * 60 * 60 * 1000;
/** How long a temporary file may lie before it is what a killed run left. */
const LEFT_MS = 60 * 60 * 1000;

/** The name of a repository: that of the git folder its worktrees share, with the app's folder in it; an app outside git is named by its own folder. */
export function repositoryId(root: string): string {
  const real = (file: string): string => { try { return fs.realpathSync.native(file); } catch { return path.resolve(file); } };
  const asked = git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir', '--show-prefix']);
  const [common = '', prefix = ''] = asked.ok ? asked.stdout.split(/\r?\n/u) : [];
  const shared = common === '' ? real(root) : real(common);
  const name = path.basename(shared) === '.git' ? path.basename(path.dirname(shared)) : path.basename(shared);
  return `${name}-${createHash('sha256').update(`${shared}\0${prefix}`).digest('hex').slice(0, 12)}`;
}

// ---- the compact form of a source's coverage ------------------------------------------------------------------------------------------------------------------

/** One source's items as the preset's reporter writes them: statements `[sl, sc, el, ec, flag]`, functions `[name, decl, loc, flag]`, branches `[type, loc, [[loc, flag]...]]`. */
export interface SourceItems {
  readonly s: JsonValue;
  readonly f: JsonValue;
  readonly b: JsonValue;
}

/** The statements when each is one whole line: runs of lines as `first, count` pairs, the length of each line, and the runs of lines the spec did not cover. */
interface Lines { readonly at: readonly number[]; readonly long: readonly number[]; readonly missed: readonly number[] }
type Packed = { readonly l: Lines; readonly f: JsonValue; readonly b: JsonValue } | SourceItems;

/** Sorted numbers as `first, count` pairs. */
function runsOf(numbers: readonly number[]): number[] {
  const runs: number[] = [];
  let next: number | undefined;
  for (const each of numbers) {
    if (each === next) runs[runs.length - 1] = (runs[runs.length - 1] as number) + 1;
    else runs.push(each, 1);
    next = each + 1;
  }
  return runs;
}

/** The numbers `runsOf` was made of. */
function numbersOf(runs: readonly number[]): number[] {
  const out: number[] = [];
  for (let at = 0; at < runs.length; at += 2) for (let step = 0; step < (runs[at + 1] as number); step += 1) out.push((runs[at] as number) + step);
  return out;
}

/** The statements of the compact form, in the order the reporter sorts them: by their JSON text. */
function statementsOf({ at, long, missed }: Lines): JsonValue {
  const uncovered = new Set(numbersOf(missed));
  return numbersOf(at).map((line, index) => ({ order: `${String(line)},`, item: [line, 0, line, long[index] as number, uncovered.has(line) ? 0 : 1] }))
    .sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0)).map(({ item }) => item);
}

/** `items` in the compact form; as they are when their statements are no whole lines, so what is read back is always what was given. */
export function packSource(items: SourceItems): Packed {
  if (!Array.isArray(items.s) || !items.s.every((item) => Array.isArray(item) && item.length === 5 && item.every((part) => typeof part === 'number'))) return items;
  const rows = [...(items.s as unknown as readonly (readonly [number, number, number, number, number])[])].sort((a, b) => a[0] - b[0]);
  const l: Lines = { at: runsOf(rows.map((row) => row[0])), long: rows.map((row) => row[3]), missed: runsOf(rows.filter((row) => row[4] === 0).map((row) => row[0])) };
  return JSON.stringify(statementsOf(l)) === JSON.stringify(items.s) ? { l, f: items.f, b: items.b } : items;
}

/** The items `packSource` was given. */
export const unpackSource = (packed: Packed): SourceItems => ('l' in packed ? { s: statementsOf(packed.l), f: packed.f, b: packed.b } : packed);

// ---- one record -----------------------------------------------------------------------------------------------------------------------------------------------

/** What stands at a path a spec looked at and that is no file. */
export type Probe = 'dir' | 'none';

/** What a spec's run rested on beside its own closure, and the key of both. */
export interface SpecHead {
  readonly spec: string;
  /** The key of the closure and of everything `reads` names. */
  readonly key: string;
  readonly reads: ToolReads;
  readonly probes: Readonly<Record<string, Probe>>;
  /** The spec passes only in an environment of its own. */
  readonly alone: boolean;
}

/** A record as it is held and written: its head, and the whole file. The coverage is unpacked only when it is asked for. */
export interface SpecRecord extends SpecHead {
  readonly bytes: Buffer;
}

/** The record of a spec that passed. */
export function specRecord(head: SpecHead, sources: Readonly<Record<string, SourceItems>>): SpecRecord {
  const packed = Object.fromEntries(Object.entries(sources).map(([source, items]) => [source, packSource(items)]));
  return { ...head, bytes: gzipSync(`${JSON.stringify(head)}\n${JSON.stringify(packed)}\n`) };
}

const textsOf = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string');
const mapOf = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The record in `bytes`, or undefined when they are not one: half written, of another form, damaged. */
export function readSpecRecord(bytes: Buffer): SpecRecord | undefined {
  try {
    const lines = gunzipSync(bytes).toString('utf8').split('\n');
    if (lines.length !== 3 || lines[2] !== '' || lines[1]?.startsWith('{') !== true) return undefined;
    const head: unknown = JSON.parse(lines[0] as string);
    if (!mapOf(head) || typeof head['spec'] !== 'string' || typeof head['key'] !== 'string' || typeof head['alone'] !== 'boolean' || !mapOf(head['probes']) || !mapOf(head['reads'])) return undefined;
    const { packages, files, entries } = head['reads'];
    if (!textsOf(packages) || !textsOf(files) || (entries !== undefined && !(mapOf(entries) && Object.values(entries).every(textsOf)))) return undefined;
    if (!Object.values(head['probes']).every((kind) => kind === 'dir' || kind === 'none')) return undefined;
    return { ...(head as unknown as SpecHead), bytes };
  } catch {
    return undefined;
  }
}

/** The coverage of a record, by source (app-relative). */
export function sourcesOf(record: SpecRecord): Record<string, SourceItems> {
  const packed = JSON.parse(gunzipSync(record.bytes).toString('utf8').split('\n')[1] as string) as Record<string, Packed>;
  return Object.fromEntries(Object.entries(packed).map(([source, items]) => [source, unpackSource(items)]));
}

// ---- the files ------------------------------------------------------------------------------------------------------------------------------------------------

/** The records of a repository's unit specs on this computer. */
export interface SpecStore {
  readonly folder: string;
  /** The kept records of the closure key `local`: the same closure can have passed over other installed packages. */
  candidates(local: string): readonly SpecRecord[];
  /** Notes that a run used a record. */
  used(local: string, record: SpecRecord): void;
  /** Keeps a record; false when the disk refused it, which is no failure of the run. */
  write(local: string, record: SpecRecord): boolean;
  drop(local: string, record: SpecRecord): void;
  /** Removes what no run used for UNUSED_MS and what killed runs left half written. */
  sweep(now?: number): void;
}

const EXTENSION = '.json.gz';

/** The store in `folder`. */
export function createSpecStore(folder: string): SpecStore {
  const folderOf = (local: string): string => path.join(folder, local);
  const fileOf = (local: string, record: SpecRecord): string => path.join(folderOf(local), record.key + EXTENSION);
  const namesIn = (at: string): string[] => { try { return fs.readdirSync(at); } catch { return []; } };
  const attempt = (act: () => void): boolean => { try { act(); return true; } catch { return false; } };
  return {
    folder,
    candidates: (local) => namesIn(folderOf(local)).filter((name) => name.endsWith(EXTENSION)).flatMap((name) => {
      const file = path.join(folderOf(local), name);
      let bytes: Buffer;
      try { bytes = fs.readFileSync(file); } catch { return []; }
      const record = readSpecRecord(bytes);
      if (record !== undefined && record.key + EXTENSION === name) return [record];
      attempt(() => fs.rmSync(file, { force: true }));
      return [];
    }),
    used: (local, record) => void attempt(() => {
      const file = fileOf(local, record);
      if (Date.now() - fs.statSync(file).mtimeMs > TOUCH_MS) fs.utimesSync(file, new Date(), new Date());
    }),
    write: (local, record) => attempt(() => {
      const file = fileOf(local, record), half = `${file}.${String(process.pid)}.tmp`;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      try {
        fs.writeFileSync(half, record.bytes);
        fs.renameSync(half, file);
      } catch (error) {
        fs.rmSync(half, { force: true });
        throw error;
      }
    }),
    drop: (local, record) => void attempt(() => fs.rmSync(fileOf(local, record), { force: true })),
    sweep: (now = Date.now()) => {
      for (const local of namesIn(folder)) {
        const at = folderOf(local);
        for (const name of namesIn(at)) attempt(() => {
          const file = path.join(at, name);
          if (now - fs.statSync(file).mtimeMs > (name.endsWith(EXTENSION) ? UNUSED_MS : LEFT_MS)) fs.rmSync(file, { force: true });
        });
        // It goes only when it is empty; a run that writes into it makes it again.
        if (namesIn(at).length === 0) attempt(() => fs.rmdirSync(at));
      }
    },
  };
}
