// file-cache.mts - what a process keeps of files it read. A lint rule lives as long as its process (an editor's server, a resident check worker), so
// what it keeps is held by the state of every file it was read from, and is read again when one of them moved.
import fs from 'node:fs';

/**
 * A process that lints once and exits sets this symbol on `globalThis` (lint/eslint-list.cts): within such a run a kept value is held against the disk once,
 * since nothing is edited under a run. A process that stays sets nothing, and every ask looks at the files.
 */
const LINT_RUN = Symbol.for('starci.lint-run');

/** The state of the file at `file`: it moves when the file is written, replaced, made or removed. */
export function fileState(file: string): string {
  const stat = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat === undefined ? 'absent' : [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('/');
}

/** Values derived from files. */
export interface FileCache<V> {
  /** The value of `key`: kept while every file `files` names stands as it did when it was made, else made again by `make`. */
  read(key: string, files: () => readonly string[], make: () => V): V;
  /** Forgets every value. */
  clear(): void;
}

/** A new, empty cache. */
export function fileCache<V>(): FileCache<V> {
  const kept = new Map<string, { state: string; run: unknown; value: V }>();
  return {
    read(key, files, make) {
      const run = (globalThis as unknown as Record<symbol, unknown>)[LINT_RUN];
      const held = kept.get(key);
      if (held !== undefined && run !== undefined && held.run === run) return held.value;
      // Taken before the value is made: a write between the two shows at the next ask.
      const state = files().map((file) => `${file}\0${fileState(file)}`).join('\n');
      const value = held?.state === state ? held.value : make();
      kept.set(key, { state, run, value });
      return value;
    },
    clear: () => kept.clear(),
  };
}
