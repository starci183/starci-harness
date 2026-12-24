// records.mts - the working set of one folder during a run: the records the family inherited, replaced key by key as its steps judge, then
// handed back to the session in one `replace`. A step that throws puts nothing, so it keeps (or loses) no record of that step.
import { compare } from './order.mjs';
import { combineHashes } from './hash.mjs';
import type { CacheRecord, CheckSession, ContentIndex, Finding, JsonValue } from './types.mjs';

const keyOf = (path: string, step: string): string => `${path}\0${step}`;

export class RecordSet {
  private readonly records = new Map<string, CacheRecord>();

  constructor(initial: readonly CacheRecord[] = []) {
    for (const record of initial) this.records.set(keyOf(record.path, record.step), record);
  }

  /** The record of (path, step) whose hash is `hash`, else undefined: a record of other content is no answer. */
  matching(path: string, step: string, hash: string): CacheRecord | undefined {
    const record = this.records.get(keyOf(path, step));
    return record?.hash === hash ? record : undefined;
  }

  /** The record of (path, step) whatever its hash, for a step that validates the record's own inputs. */
  get(path: string, step: string): CacheRecord | undefined {
    return this.records.get(keyOf(path, step));
  }

  put(record: CacheRecord): void {
    this.records.set(keyOf(record.path, record.step), record);
  }

  /** Drops the record of (path, step), if any. */
  delete(path: string, step: string): void {
    this.records.delete(keyOf(path, step));
  }

  /** Whether the set holds a record of `step`. */
  hasStep(step: string): boolean {
    return [...this.records.values()].some((record) => record.step === step);
  }

  /** Drops every record of `step` whose path is not in `keep`: a deleted path drops every record it owns. */
  retain(step: string, keep: ReadonlySet<string>): void {
    for (const [key, record] of this.records) if (record.step === step && !keep.has(record.path)) this.records.delete(key);
  }

  /** Drops every record whose step starts with `prefix` and whose path is not in `keep`. */
  retainPrefix(prefix: string, keep: ReadonlySet<string>): void {
    for (const [key, record] of this.records) if (record.step.startsWith(prefix) && !keep.has(record.path)) this.records.delete(key);
  }

  /** Drops every record whose step starts with `prefix` and is not one of `keep`: a unit step no rule asked for this run belongs to no rule any more. */
  dropPrefixExcept(prefix: string, keep: ReadonlySet<string>): void {
    for (const [key, record] of this.records) if (record.step.startsWith(prefix) && !keep.has(record.step)) this.records.delete(key);
  }

  /** Every finding the records of `step` hold. */
  findings(step: string): Finding[] {
    return [...this.records.values()].filter((record) => record.step === step).flatMap((record) => record.findings);
  }

  toArray(): CacheRecord[] {
    return [...this.records.values()].sort((a, b) => compare(a.path, b.path) || compare(a.step, b.step));
  }
}

/** The key of an input set: the sha256 of its members and their hashes, `absent` for a member the work tree no longer holds. */
export function keyOfPaths(index: ContentIndex, paths: readonly string[], extra: Readonly<Record<string, string>> = {}): string {
  const parts: Record<string, string> = { ...extra };
  for (const file of paths) parts[`path:${file}`] = index.hashOf(file) ?? 'absent';
  return combineHashes(parts);
}

/**
 * One scoped step: reuses the recorded `data` when the family runs diff and the record's key is `key`; else computes, and stores unless the
 * step's inputs (`inputs`, tracked paths) were edited during the run or `store(value)` says the result must not be kept (a timeout is never
 * stored). `compact` is the record's findings, for the new / known / fixed comparison.
 */
export async function scopedStep<T extends JsonValue>(
  session: CheckSession,
  records: RecordSet,
  step: { readonly path: string; readonly step: string; readonly key: string; readonly reuse: boolean; readonly inputs: readonly string[]; readonly captured?: Readonly<Record<string, string>>; compute(): T | Promise<T>; compact(value: T): Finding[]; store?(value: T): boolean },
): Promise<{ value: T; reused: boolean }> {
  const held = step.reuse ? records.matching(step.path, step.step, step.key) : undefined;
  if (held?.data !== undefined) return { value: held.data as T, reused: true };
  const value = await step.compute();
  if ((step.store?.(value) ?? true) && session.unchanged(step.inputs, step.captured)) records.put({ path: step.path, step: step.step, hash: step.key, findings: step.compact(value), data: value });
  return { value, reused: false };
}

/** The placeholder a record's data holds for the app root, so a record names no path of the host it was written on. */
export const APP_ROOT_TOKEN = '<app>';

/** Maps every string of a JSON value through `map`. */
const mapStrings = (value: JsonValue, map: (text: string) => string): JsonValue => {
  if (typeof value === 'string') return map(value);
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, map));
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapStrings(item, map)]));
  return value;
};

/** The spellings of a folder a tool may print: as given, with forward slashes, and each with a trailing separator. */
const spellings = (root: string): string[] => [...new Set([root, root.split('\\').join('/')])].filter((form) => form !== '').sort((a, b) => b.length - a.length);

/**
 * A tool's result made portable for a committed record: every path under `root` it names (a resolved module, a loaded file, the folder it judged)
 * starts with APP_ROOT_TOKEN and uses forward slashes, so one commit writes the same bytes in every checkout and on CI (contexts/lane/cache/machine-local.yaml: no absolute paths). `hostData` turns it back into this checkout's paths when the record is served.
 */
export function portableData(value: JsonValue, root: string): JsonValue {
  const forms = spellings(root);
  return mapStrings(value, (text) => {
    const form = forms.find((candidate) => text === candidate || text.startsWith(`${candidate}/`) || text.startsWith(`${candidate}\\`));
    return form === undefined ? text : `${APP_ROOT_TOKEN}${text.slice(form.length).split('\\').join('/')}`;
  });
}

/** A record's portable data with APP_ROOT_TOKEN read as `root` again, in the separator this host's paths take. */
export function hostData(value: JsonValue, root: string, sep: string): JsonValue {
  return mapStrings(value, (text) => (text === APP_ROOT_TOKEN || text.startsWith(`${APP_ROOT_TOKEN}/`) ? `${root}${text.slice(APP_ROOT_TOKEN.length).split('/').join(sep)}` : text));
}

/** The machine-local records of a folder (CheckSession.localRecords), none for a session that keeps none. */
export const localRecordsOf = (session: CheckSession, folder: string): readonly CacheRecord[] => session.localRecords?.(folder) ?? [];

/** Replaces the machine-local records of a folder (CheckSession.replaceLocal); a session that keeps none drops them. */
export const replaceLocalRecords = (session: CheckSession, folder: string, records: readonly CacheRecord[]): void => session.replaceLocal?.(folder, records);
