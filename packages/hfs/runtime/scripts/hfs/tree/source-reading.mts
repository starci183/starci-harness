// source-reading.mts - what the parse of a source file is asked for: the skeleton the molds judge by, and the packages the file takes. In a run each file is parsed once:
// the molds of both sides and the package rules, on whatever thread, get what the first of them read.
import { SharedStrings, shareStrings, type SharedStringsMemory } from '../../lib/shared-strings.mjs';
import { currentTexts, fileText } from '../../lib/tree-texts.mjs';
import type { TypeScriptApi } from '../architecture/config.mjs';
import { packageUses, type Use } from './package-uses.mjs';
import { skeletonReader } from './read-skeleton.mjs';
import type { Skeleton } from './skeleton.mjs';

/** What the threads are handed, beside the texts of the tree, by whose list of files it counts. */
export interface SharedReading { readonly skeletons: SharedStringsMemory; readonly uses: SharedStringsMemory }

export const shareReading = (files: number): SharedReading => ({ skeletons: shareStrings(files), uses: shareStrings(files) });

interface Read { readonly skeleton: Skeleton; readonly uses: readonly Use[] }
/** What this call read: the skeleton as JSON too, unless JSON would change it. */
interface Own extends Read { readonly json: string | undefined }

/**
 * Whether JSON gives a value back as it was. It splits an object held at two places, and the names of one pattern hold one value, which the rules tell by its identity and say
 * once; it also loses the sign of a zero, a number past the last one and a key without a value.
 */
export const survivesJson = (value: unknown, seen: Set<object> = new Set()): boolean => {
  if (typeof value === 'number') return Number.isFinite(value) && !Object.is(value, -0);
  if (typeof value !== 'object' || value === null) return value !== undefined;
  if (seen.has(value)) return false;
  seen.add(value);
  return Object.values(value).every(item => survivesJson(item, seen));
};
/** What the threads share of a reading; one that JSON would change each thread reads for itself. */
const asJson = (read: Skeleton | readonly Use[]): string | undefined => (survivesJson(read) ? JSON.stringify(read) : undefined);

/** Gives the words of a value that came as JSON the one string this thread has for each: a side says the same few over and over, and JSON makes each a string of its own. */
const withWords = <T,>(value: T, words: Map<string, string>): T => {
  if (typeof value !== 'object' || value === null) return value;
  const held = value as Record<string, unknown>;
  for (const key of Object.keys(held)) {
    const item = held[key];
    if (typeof item !== 'string') { withWords(item, words); continue; }
    const known = words.get(item);
    if (known === undefined) words.set(item, item); else held[key] = known;
  }
  return value;
};

/** The reading of one thread; without a share in the run it keeps nothing. */
export class SourceReading {
  private readonly skeletons: SharedStrings | undefined;
  private readonly uses: SharedStrings | undefined;
  private readonly words = new Map<string, string>();
  private readonly readers = new Map<TypeScriptApi, (absolute: string) => Read>();

  constructor(shared?: SharedReading) {
    this.skeletons = shared && new SharedStrings(shared.skeletons);
    this.uses = shared && new SharedStrings(shared.uses);
  }

  /** `isLast` says no other part will ask for this skeleton, so that it is not kept for one. */
  skeletonOf(ts: TypeScriptApi, absolute: string, isLast = false): Skeleton {
    const { index, own } = this.read(ts, absolute, isLast);
    const held = own ? own.json : index === undefined ? undefined : this.skeletons?.text(index);
    if (own && held === undefined) return own.skeleton;
    // A side keeps its skeletons to the end, and one made from JSON takes half the room of the one the reader put together.
    return typeof held === 'string' ? withWords(JSON.parse(held) as Skeleton, this.words) : this.parse(ts, absolute).skeleton;
  }

  usesOf(ts: TypeScriptApi, absolute: string): readonly Use[] {
    const { index, own } = this.read(ts, absolute);
    if (own) return own.uses;
    const held = index === undefined ? undefined : this.uses?.text(index);
    return typeof held === 'string' ? JSON.parse(held) as Use[] : this.parse(ts, absolute).uses;
  }

  /** Sees to it that the file is read; `own` when it was this call that read it. */
  private read(ts: TypeScriptApi, absolute: string, isLast = false): { index?: number | undefined; own?: Own | undefined } {
    const index = currentTexts()?.indexOf(absolute);
    if (index === undefined) return {};
    let own: Own | undefined;
    // Who finds the skeleton made finds the uses made too.
    this.skeletons?.make(index, () => {
      const read = this.parse(ts, absolute), json = asJson(read.skeleton);
      own = { ...read, json };
      this.uses?.make(index, () => asJson(read.uses));
      return isLast ? undefined : json;
    });
    return { index, own };
  }

  private parse(ts: TypeScriptApi, absolute: string): Read {
    let known = this.readers.get(ts);
    if (known === undefined) {
      const read = skeletonReader(ts);
      this.readers.set(ts, known = (file) => {
        let uses: readonly Use[] = [];
        const skeleton = read(file, fileText(file), (source) => { uses = packageUses(ts, source); });
        return { skeleton, uses };
      });
    }
    return known(absolute);
  }
}

let current: SourceReading | null = null;

/** Runs `run` with one reading of the sources: until it is done, every rule that asks for a parse is answered from it. */
export async function withReading<T>(reading: SourceReading, run: () => T | Promise<T>): Promise<T> {
  const outer = current;
  current = reading;
  try { return await run(); } finally { current = outer; }
}

/** The reading of the run, or null outside one. */
export const currentReading = (): SourceReading | null => current;
