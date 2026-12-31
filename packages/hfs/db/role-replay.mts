import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseScope } from '../runtime/scripts/hfs/database/databases.mjs';
import { refusal } from '../stack/errors.mjs';

/** Only the historical, bootstrap-equivalent role preamble can be replayed as a check. */
export function replaySql(database: DatabaseScope, file: string, bytes: Buffer): string {
  const proof = database.bootstrapRoleReplay;
  const sql = bytes.toString('utf8');
  if (!proof || proof.file !== file) return sql;
  const role = database.roles.app;
  const reject = () => refusal('DB_ROLE_REPLAY_INVALID', file + ': expected the original migration and the exact bootstrap role preamble');
  if (createHash('sha256').update(bytes).digest('hex') !== proof.sha256 || !/^[a-z_][a-z0-9_]*$/u.test(role) || !Buffer.from(sql).equals(bytes)) throw reject();
  const alter = 'alter role ' + role + ' login noinherit nocreatedb nocreaterole;';
  const lines = sql.split('\n');
  const index = lines.indexOf(alter);
  if (index < 0 || lines.lastIndexOf(alter) !== index) throw reject();
  const guard = [
    'do $$', 'begin',
    "if not exists (select 1 from pg_catalog.pg_roles where rolname = '" + role + "') then",
    'create role ' + role + ' login noinherit nosuperuser nobypassrls nocreatedb nocreaterole;',
    'end if;', 'end;', '$$;',
  ];
  const prefix = lines.slice(0, index).map(line => line.trim()).filter(line => line && !line.startsWith('--'));
  if (prefix.join('\n') !== guard.join('\n')) throw reject();
  lines[index] = [
    'do $verify_bootstrap$ begin',
    "  if not exists (select 1 from pg_catalog.pg_roles where rolname = '" + role + "'",
    '    and rolcanlogin and not rolinherit and not rolcreatedb and not rolcreaterole',
    '    and not rolsuper and not rolbypassrls and not rolreplication) then',
    "    raise exception 'DB_ROLE_REPLAY_MISMATCH: application role differs from bootstrap';",
    '  end if;',
    'end; $verify_bootstrap$;',
  ].join('\n');
  return lines.join('\n');
}

/** Keep psql file semantics for long migrations, including the database-container client. */
export function withReplayFile(database: DatabaseScope, original: string, apply: (file: string) => void): void {
  const file = path.basename(original);
  if (database.bootstrapRoleReplay?.file !== file) return apply(original);
  const sql = replaySql(database, file, fs.readFileSync(original));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-role-replay-'));
  const copy = path.join(dir, file);
  try {
    fs.writeFileSync(copy, sql, { flag: 'wx', mode: 0o600 });
    apply(copy);
  } finally {
    fs.rmSync(copy, { force: true });
    fs.rmdirSync(dir);
  }
}
