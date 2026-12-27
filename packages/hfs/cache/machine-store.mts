// machine-store.mts - the store of this machine that every worktree reads (contexts/lane/cache/machine-local.yaml): results keyed by the content of everything they
// were made from, so where they were made says nothing. It is host state under the tool cache, never committed and never read by CI. Each kind keeps its newest
// entries only. A disk error is a miss, never a failure of the run.
import fs from 'node:fs';
import path from 'node:path';
import { toolCacheDir } from './run-log.mjs';

/** The entries a kind keeps. */
export const STORE_KEEPS = 200;

export interface MachineStore {
  /** The value recorded under `key`, or undefined. */
  read(kind: string, key: string): unknown;
  /** Records `value` under `key`. */
  write(kind: string, key: string, value: unknown): void;
  /** The folder of the entries of `kind`, for a kind that keeps files. */
  folder(kind: string): string;
  /** Drops the oldest entries of `kind` past the newest STORE_KEEPS. */
  trim(kind: string): void;
}

/** The store beside the app's tool caches (`<tool cache home>/store`). */
export function machineStore(repoRoot: string, env: NodeJS.ProcessEnv): MachineStore {
  const home = path.join(path.dirname(path.dirname(toolCacheDir(repoRoot, env))), 'store');
  const folder = (kind: string): string => path.join(home, kind);
  const file = (kind: string, key: string): string => path.join(folder(kind), `${key}.json`);
  const trim = (kind: string): void => {
    try {
      const entries = fs.readdirSync(folder(kind)).map((name) => ({ name, at: fs.statSync(path.join(folder(kind), name)).mtimeMs })).sort((a, b) => b.at - a.at);
      for (const { name } of entries.slice(STORE_KEEPS)) fs.rmSync(path.join(folder(kind), name), { recursive: true, force: true });
    } catch { /* nothing to trim */ }
  };
  return {
    folder,
    trim,
    read(kind, key) {
      try {
        const value: unknown = JSON.parse(fs.readFileSync(file(kind, key), 'utf8'));
        const now = new Date();
        fs.utimesSync(file(kind, key), now, now);
        return value;
      } catch {
        return undefined;
      }
    },
    write(kind, key, value) {
      try {
        fs.mkdirSync(folder(kind), { recursive: true });
        const temp = `${file(kind, key)}.tmp-${String(process.pid)}`;
        fs.writeFileSync(temp, `${JSON.stringify(value)}\n`);
        fs.renameSync(temp, file(kind, key));
        trim(kind);
      } catch { /* host state only */ }
    },
  };
}
