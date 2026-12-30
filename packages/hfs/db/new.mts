// new.mts - `starci app db new [--contract] [--database <name>] <kebab-name>`: creates the next migration db/migrations/<database>/<ts14>_<kebab-name>.sql
// (slot app.db.migrations), stamped with the current UTC instant and strictly after every committed active migration, so DB_MIGRATION_SHAPE holds from birth.
// With --contract the file is <ts14>_contract_<kebab-name>.sql, the name of a migration a deploy applies only after the release is accepted. It is an offer:
// no check asks what a migration drops, nor what it is called (contexts/release/migration/shape.yaml).
import fs from 'node:fs';
import path from 'node:path';
import { byCodeUnit } from '../runtime/engine/by-code-unit.mjs';
import { chooseDatabase, databasesOf } from '../runtime/scripts/hfs/databases.mjs';
import { refusal } from '../stack/errors.mjs';
import { runVerb } from '../release/index.mjs';
import type { FlagSpec, VerbContext, VerbIo, VerbResult } from '../release/index.mjs';

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const STAMPED = /^(\d{14})_/u;
/** A name that spells the contract marker by hand. */
const MARKED = /^contract(?:[-_]|$)/u;
/** The one form that writes a contract migration. */
export const CONTRACT_FORM = 'starci app db new --contract <kebab-name>';

/** The fourteen-digit UTC stamp of `ms`. */
export const stampAt = (ms: number): string => new Date(ms).toISOString().replace(/[-:T]/gu, '').slice(0, 14);

/** The next stamp: now, or one second after the newest active migration when the clock is behind it. */
export function nextStamp(existing: readonly string[], nowMs: number): string {
  const last = existing.map((file) => STAMPED.exec(file)?.[1]).filter((stamp): stamp is string => Boolean(stamp)).sort(byCodeUnit).at(-1);
  const now = stampAt(nowMs);
  if (last === undefined || now > last) return now;
  const at = Date.UTC(Number(last.slice(0, 4)), Number(last.slice(4, 6)) - 1, Number(last.slice(6, 8)), Number(last.slice(8, 10)), Number(last.slice(10, 12)), Number(last.slice(12, 14))) + 1000;
  return stampAt(at);
}

/** Writes an empty forward-only migration named `name` and answers its app-relative path. */
export function newMigration(ctx: VerbContext, name: unknown, requested?: string, contract = false): VerbResult {
  if (typeof name !== 'string' || !KEBAB.test(name) || MARKED.test(name)) {
    throw refusal('DB_USAGE', `db new takes one kebab-case name (letters, digits and single dashes) that does not spell \`contract\` itself; a migration a deploy applies after the release is accepted is \`${CONTRACT_FORM}\``);
  }
  let declaration: unknown = null;
  try { declaration = JSON.parse(fs.readFileSync(path.join(ctx.cwd, 'hfs.json'), 'utf8')); } catch { declaration = null; }
  const choice = chooseDatabase(databasesOf(declaration), requested);
  if (choice.problem) throw refusal(choice.problem.code, choice.problem.message);
  const MIGRATIONS_DIR = choice.database.migrationsDir;
  const dir = path.join(ctx.cwd, MIGRATIONS_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const existing = fs.readdirSync(dir).filter((file) => file.endsWith('.sql'));
  const file = `${nextStamp(existing, ctx.now())}_${contract ? 'contract_' : ''}${name}.sql`;
  fs.writeFileSync(path.join(dir, file), `-- ${name}: forward-only; immutable once on origin/main.\n`, { flag: 'wx' });
  const rel = `${MIGRATIONS_DIR}/${file}`;
  return { ok: true, lines: [`created ${rel}`], data: { path: rel } };
}

/** The flags of `starci app db new <kebab-name>`; the parser refuses every other. */
export const SPEC: FlagSpec = { boolean: ['--contract', '--json'], value: ['--database'] };

export function dbNewMain(argv: string[], io: VerbIo = {}): Promise<number> {
  return runVerb({
    label: 'starci app db new', name: 'db new', code: 'DB_USAGE', io, argv, spec: SPEC,
    run: (ctx, flags, positional) => {
      if (positional.length !== 1) throw refusal('DB_USAGE', 'db new takes exactly one migration name');
      return newMigration(ctx, positional[0], flags.database as string | undefined, flags.contract === true);
    },
  });
}
