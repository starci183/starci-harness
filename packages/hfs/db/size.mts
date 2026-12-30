// size.mts - `starci app db size`: the size in bytes of every database the app declares (or one), as the migrate image reads their URLs. It is what an
// installer asks before it takes a backup (is there room on the disk?) instead of `psql -c 'select pg_database_size(...)'` in a shell script (`host-cron`).
import { refusal } from '../stack/errors.mjs';
import { runVerb } from '../release/index.mjs';
import type { FlagSpec, VerbIo, VerbResult } from '../release/index.mjs';
import { inspect, resultLine, selectTargets, withFailureResult } from './targets.mjs';

/** The flags of `starci app db size`; the parser refuses every other. */
export const SPEC: FlagSpec = { boolean: ['--json'], value: ['--db-url-env', '--database'] };

/** One database of the answer: the declared names that live in it, the PostgreSQL database and its bytes. */
export interface SizeRow { names: string[]; database: string; bytes: number }

/**
 * `{ databases: [{ names, database, bytes }], totalBytes }`: one row per physical database (declared names that share a connection are one row, counted
 * once in the total). Read-only; needs no arming.
 */
export function sizeDatabases(ctx: Parameters<typeof selectTargets>[0], options: { database?: string | undefined; urlEnv?: string | undefined } = {}): VerbResult {
  const databases: SizeRow[] = selectTargets(ctx, options).map(({ names, target }) => { const { database, bytes } = inspect(ctx, target); return { names, database, bytes }; });
  const totalBytes = databases.reduce((sum, row) => sum + row.bytes, 0);
  const data = { databases, totalBytes };
  return { ok: true, lines: [...databases.map((row) => `${row.names.join(', ') || row.database}  ${row.database}  ${row.bytes} bytes`), `total ${totalBytes} bytes`, resultLine({ verb: 'db size', ok: true, ...data })], data };
}

export function dbSizeMain(argv: string[], io: VerbIo = {}): Promise<number> {
  return runVerb({ label: 'starci app db size', name: 'db size', code: 'DB_USAGE', io, argv, spec: SPEC,
    run: (ctx, flags, positional) => withFailureResult(ctx, 'db size', flags.json === true, () => {
      if (positional.length) throw refusal('DB_USAGE', 'size takes flags only');
      return sizeDatabases(ctx, { database: flags.database as string | undefined, urlEnv: flags['db-url-env'] as string | undefined });
    }) });
}
