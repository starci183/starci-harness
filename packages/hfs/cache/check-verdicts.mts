// check-verdicts.mts - the verdicts of the project checks (cache/project-checks.mts) and of the nivoos package checks (cache/nivoos-package-check.mts), kept in the records of `check/build`
// beside the CI-parity verdicts, each under its own step, so a check that declares what it reads is judged again only when something it reads changed. A verdict is keyed on the tracked
// files the check declares (by content hash), what else decides it (the Node major, the commit a ref names, the code that launches it) and what its run really read besides
// (recorded-reads.mts: the packages it loaded, the helpers it imported, the files and folders it looked at), and is stored only when the check ran to its own exit and none of what it read
// changed during the run. A run that could not be followed is keyed on the harness version and the whole lockfile, and on what the recorder did see of it (`seen`). A check that declares nothing it reads has no key and runs every
// time, as before (`project-check-failed`).
import { git } from './git.mjs';
import { combineHashes, hashText } from './hash.mjs';
import { RecordSet, localRecordsOf, replaceLocalRecords } from './records.mjs';
import { keyOfMarks, keyOfRun, marksOfData, type RunReads } from './recorded-reads.mjs';
import { HEAP_EXHAUSTED } from '../runtime/scripts/api/node/run-node.mjs';
import type { CacheRecord, CheckSession, JsonValue } from './types.mjs';

/** The folder of the verdicts: the build family's, whose other records (the CI-parity steps) this book keeps. */
export const VERDICT_FOLDER = 'check/build';

/** A key and what it was taken from. */
interface KeyOfInputs {
  readonly key: string;
  /** The tracked paths the check reads, for the "unchanged during the run" test, and the hash the key took of each. */
  readonly inputs: readonly string[];
  readonly captured: Readonly<Record<string, string>>;
}

/** What a verdict is keyed on: every input the check declares, which is the key of a run whose other reads are known. */
export interface VerdictKey extends KeyOfInputs {
  /** The key of a run whose other reads are not known: these inputs, the harness version and the whole lockfile. */
  readonly whole: () => KeyOfInputs;
}

/** Whether `file` lies at or under `prefix` (a folder or a file, app-relative posix). */
export const under = (file: string, prefix: string): boolean => prefix === '.' || prefix === '' || file === prefix || file.startsWith(`${prefix.replace(/\/$/u, '')}/`);

/**
 * The key of a check that reads `reads` (tracked files or folders, app-relative): the content hash of every tracked path at or under them (`absent` for none), `extra` (named
 * inputs: the check's own file, the Node major, a ref's commit). A read that matches no tracked path is itself part of the key, so adding the first file re-keys.
 */
export function verdictKey(session: CheckSession, reads: readonly string[], extra: Readonly<Record<string, string>>): VerdictKey {
  const captured: Record<string, string> = {};
  for (const file of session.index.paths) if (reads.some((prefix) => under(file, prefix))) captured[file] = session.index.hashOf(file) ?? 'absent';
  const parts: Record<string, string> = { '#reads': reads.join('\0'), '#node': process.versions.node.split('.')[0] ?? '', ...extra };
  for (const [file, hash] of Object.entries(captured)) parts[`path:${file}`] = hash;
  const own: KeyOfInputs = { key: combineHashes(parts), inputs: Object.keys(captured), captured };
  return { ...own, whole: () => wholeKey(session, own) };
}

/** `own` with the harness version and the whole lockfile. */
export const wholeKey = (session: CheckSession, own: KeyOfInputs): KeyOfInputs => ({ ...own, key: keyOfRun(session, own.key, null) });

/** The marks a record of an unfollowed run carries in `data.seen`, or null when it carries none. */
const seenOfData = (data: JsonValue | undefined): readonly string[] | null =>
  data !== null && typeof data === 'object' && !Array.isArray(data) ? marksOfData({ marks: (data as { readonly [key: string]: JsonValue })['seen'] ?? null }) : null;

/** The code of the functions that launch a check and read its exit, as part of its key: they judge with it. */
export const codeOf = (...judges: readonly ((...args: never[]) => unknown)[]): string => hashText(judges.map(String).join('\n'));

/** The verdict a check recorded: green, or red with the message its finding carries. */
export interface Verdict { readonly red: boolean; readonly message: string }

/**
 * The verdicts of one step (`project-check`, `nivoos-package`) of the folder, read at the start of a run and written back whole, every other step's record kept. A verdict
 * whose key holds what the checkout fetched (a remote ref) or built rather than what its commit carries is put `local`: it is kept in the machine-local records
 * (CheckSession.localRecords), never in the committed folder, so two checkouts of one commit commit the same bytes (contexts/work/lane.md).
 */
export class VerdictBook {
  private readonly records: RecordSet;
  private readonly local: RecordSet;
  private readonly live = new Set<string>();
  private readonly session: CheckSession;
  private readonly step: string;
  private readonly reuse: boolean;

  constructor(session: CheckSession, step: string, reuse: boolean) {
    this.session = session;
    this.step = step;
    this.reuse = reuse;
    this.records = new RecordSet(session.records(VERDICT_FOLDER));
    this.local = new RecordSet(localRecordsOf(session, VERDICT_FOLDER));
  }

  /** The verdict recorded for `id` under this key and everything its run read as it is now, when the run may read the cache. */
  held(id: string, key: VerdictKey, local = false): Verdict | undefined {
    this.live.add(id);
    const found = this.reuse ? (local ? this.local : this.records).get(id, this.step) : undefined;
    // The key of an unfollowed run reads the whole harness: it is not worked out for a check that has no verdict to compare it with.
    if (found === undefined || found.hash !== this.hashOf(key, found.data)) return undefined;
    const data = found.data as { red?: unknown; message?: unknown } | undefined;
    return data === undefined ? undefined : { red: data.red === true, message: typeof data.message === 'string' ? data.message : '' };
  }

  /** The hash of a record whose `data` this is: the key with the marks of a followed run, else the wide key, with the marks an unfollowed run did leave (`data.seen`). */
  private hashOf(key: VerdictKey, data: JsonValue | undefined): string {
    const marks = marksOfData(data);
    if (marks !== null) return keyOfRun(this.session, key.key, marks);
    const seen = seenOfData(data), whole = key.whole().key;
    return seen === null ? whole : keyOfMarks(this.session, whole, seen);
  }

  /** Records the verdict of a check that ran to its own exit, when nothing it read changed while it ran. `reads` is what its run read besides what its key holds. */
  put(id: string, key: VerdictKey, verdict: Verdict, local = false, reads: RunReads = { untraced: 'its run was not followed' }): void {
    this.live.add(id);
    // The run judged anew, so what was held goes, whether or not this verdict can be kept; a verdict lives in one place, committed or local.
    this.forget(id);
    if ('unstable' in reads) return;
    const marks = 'marks' in reads ? reads.marks : null;
    const { inputs, captured } = marks === null ? key.whole() : key;
    if (!this.session.unchanged(inputs, captured)) return;
    const seen = 'marks' in reads ? undefined : reads.seen;
    const data = { red: verdict.red, message: verdict.message, ...(marks !== null ? { marks } : seen === undefined ? {} : { seen }) } as JsonValue;
    const record: CacheRecord = { path: id, step: this.step, hash: this.hashOf(key, data), findings: [], data };
    (local ? this.local : this.records).put(record);
  }

  /** Forgets every verdict of `id`: a run that came to none leaves none, and an older one must not speak for it. */
  forget(id: string): void {
    this.records.delete(id, this.step);
    this.local.delete(id, this.step);
  }

  /** Forgets the committed verdict of `id` (one that is now kept locally, or not kept at all). */
  dropCommitted(id: string): void {
    this.records.delete(id, this.step);
  }

  /** Writes the folder back: the verdicts of this step for the checks that exist now, every other step's records as they were. */
  finish(): void {
    this.records.retain(this.step, this.live);
    this.local.retain(this.step, this.live);
    this.session.replace(VERDICT_FOLDER, this.records.toArray());
    replaceLocalRecords(this.session, VERDICT_FOLDER, this.local.toArray());
  }
}

/**
 * True when a run came to a verdict of its own: it started, nothing killed it or ran out of time, and neither it nor a program it started ran out of memory. Any other end says
 * nothing about the tree, so it is kept nowhere, not even as a red.
 */
export const judgedByItself = ({ status, signal, error, stdout, stderr }: { readonly status: number | null; readonly signal?: string | null | undefined; readonly error?: unknown; readonly stdout: string; readonly stderr: string }): boolean =>
  error === undefined && (signal ?? null) === null && status !== null && status >= 0 && status < 128 && !HEAP_EXHAUSTED.test(`${stdout}\n${stderr}`);

/** The object a git revision names, `origin/dev:packages/x/seed` (a ref and a path: the tree or blob of that path at the ref), as its sha; null when git cannot name it (no such ref or path). */
export function revisionSha(root: string, revision: string): string | null {
  const answer = git(root, ['rev-parse', '--verify', '--quiet', revision]);
  const sha = answer.stdout.trim();
  return answer.ok && /^[0-9a-f]{40,64}$/u.test(sha) ? sha : null;
}
