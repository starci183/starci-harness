// tree-texts.mts - the texts of a tree for the length of one run: every file is read from the disk once, whichever rule or thread asks first, and nothing outlives the run.
// Who reads outside a run reads the disk.
import fs from 'node:fs';
import path from 'node:path';
import { SharedStrings, shareStrings, type Made, type SharedStringsMemory } from './shared-strings.mjs';

/** What the threads of a run share. It is handed to a thread as it is. */
export interface SharedTexts {
  readonly root: string;
  /** Paths below the root, forward slashes. */
  readonly files: readonly string[];
  readonly memory: SharedStringsMemory;
}

/** A longer file is read again each time: a tree holds a hundred of them, a third of its bytes, and few rules ask for one. */
const KEPT_BYTES = 128 * 1024;

export const shareTexts = (root: string, files: readonly string[]): SharedTexts => ({ root: path.resolve(root), files, memory: shareStrings(files.length) });

/** The texts of a run, as one thread sees them. */
export class TreeTexts {
  readonly shared: SharedTexts;
  private readonly places: ReadonlyMap<string, number>;
  private readonly strings: SharedStrings;

  constructor(shared: SharedTexts) {
    this.shared = shared;
    this.places = new Map(shared.files.map((file, index) => [path.join(shared.root, file), index]));
    this.strings = new SharedStrings(shared.memory);
  }

  /** Where a file stands in the list, by its absolute path. */
  indexOf(absolute: string): number | undefined { return this.places.get(path.normalize(absolute)); }

  /** The text of a file; null for one that is not there or is no text; undefined when the disk has to be asked. */
  at(index: number): string | null | undefined { return this.strings.at(index, () => this.load(index)); }

  private load(index: number): Made {
    try {
      const file = path.join(this.shared.root, this.shared.files[index] as string);
      if (fs.statSync(file).size > KEPT_BYTES) return undefined;
      const held = fs.readFileSync(file);
      return held.includes(0) ? null : held;
    } catch { return null; }
  }
}

let current: TreeTexts | null = null;

/** Runs `run` with the texts of one tree: until it is done, every read of a file of it is answered from them. */
export async function withTexts<T>(texts: TreeTexts, run: () => T | Promise<T>): Promise<T> {
  const outer = current;
  current = texts;
  try { return await run(); } finally { current = outer; }
}

/** The texts of the run, or null outside one. */
export const currentTexts = (): TreeTexts | null => current;

/** The text of a file by its absolute path: null for one that is not there or is no text, undefined when this run does not hold it and the disk has to be asked. */
export const heldText = (absolute: string): string | null | undefined => {
  const index = current?.indexOf(absolute);
  return index === undefined ? undefined : (current as TreeTexts).at(index);
};

/** A file as `fs.readFileSync(absolute, 'utf8')` gives it, its errors included: what this run does not hold comes from the disk. */
export const fileText = (absolute: string): string => heldText(absolute) ?? fs.readFileSync(absolute, 'utf8');
