// Machine schema lifecycle runs only through the machine store's connection owner.
import fs from 'node:fs';
import { sha256 } from '../digest.mjs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { artifactRoot } from './blob.mjs';
import { hasTable } from '../../scripts/lib/sqlite.mjs';
import type { SqlDb, SqlRow } from './sqlite-types.mjs';

/** One object of the machine schema (table, index, trigger, view) with its name-and-spelling-insensitive identity. */
export interface SchemaObject { type: string; name: string; tbl_name: string; sql: string | null; identity: string }

const require = createRequire(import.meta.url);
// SQLite ALTER RENAME quotes identifiers. Preserve literals/constraints while ignoring that spelling and formatting.
const SQL_IDENTITY_TOKEN_PARTS = [
  String.raw`--[^\r\n]*`, String.raw`\/\*[\s\S]*?\*\/`, "'[^']*(?:''[^']*)*'",
  '"[^"]*(?:""[^"]*)*"', '`[^`]*(?:``[^`]*)*`', String.raw`\[[^\]]*\]`,
  '[a-z_][a-z_0-9]*', String.raw`\d+(?:\.\d+)?`, String.raw`[^\s]`,
];
const SQL_IDENTITY_TOKENS = new RegExp(SQL_IDENTITY_TOKEN_PARTS.join('|'), 'gi');

function sqlIdentity(sql: unknown): string {
  const tokens = Array.from(String(sql).matchAll(SQL_IDENTITY_TOKENS), (found) => found[0] as string);
  const normalized: string[] = tokens.filter(token => !token.startsWith('--') && !token.startsWith('/*')).map(token => {
    if (token.startsWith("'")) return token;
    if (token.startsWith('"')) return token.slice(1, -1).replaceAll('""', '"').toLowerCase();
    if (token.startsWith('`')) return token.slice(1, -1).replaceAll('``', '`').toLowerCase();
    if (token.startsWith('[')) return token.slice(1, -1).toLowerCase();
    return token.toLowerCase();
  });
  for (const at of [2, 3]) if (normalized.slice(at, at + 3).join(' ') === 'if not exists') normalized.splice(at, 3);
  return JSON.stringify(normalized);
}
/** Canonical object identities include attached indexes and triggers, regardless of their names. */
export const readSchemaObjects = (db: SqlDb): SchemaObject[] => db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT GLOB 'sqlite_*' ORDER BY type,name")
  .all().map((row): SchemaObject => ({ type: row.type, name: row.name, tbl_name: row.tbl_name, sql: row.sql, identity: sqlIdentity(row.sql) }));

/** Describe canonical DDL in an isolated reference; no project or host store is opened. */
export function describeSchema(sql: string): { objects: SchemaObject[]; blobRefs: SqlRow[] } {
  const { DatabaseSync } = require('node:sqlite'), reference = new DatabaseSync(':memory:');
  try {
    reference.exec(sql);
    return { objects: readSchemaObjects(reference),
      blobRefs: reference.prepare('SELECT table_name,column_name FROM blob_ref_columns ORDER BY table_name,column_name').all() };
  } finally { reference.close(); }
}
function rollbackSchema(db: SqlDb, error: unknown): never {
  try { db.exec('ROLLBACK'); }
  catch (rollbackError) { throw new AggregateError([error, rollbackError], 'machine schema failed and rollback failed', { cause: rollbackError }); }
  throw error;
}

/** Create the current schema on an empty file. Check existing stores against their declared version. */
/** What the schema lifecycle is built from: the schema name and version, its DDL file, the controllers, the runtime rev and the pragma reader. */
export interface MachineSchemaDeps {
  schema: string;
  version: number;
  initSqlFile: string;
  controllers: readonly string[];
  runtimeRev(): string;
  pragma(db: SqlDb, name: string): unknown;
}
export function machineSchemaMethods({ schema: MACHINE_SCHEMA, version: MACHINE_VERSION, initSqlFile: INIT_SQL_FILE, controllers: CONTROLLERS, runtimeRev, pragma }: MachineSchemaDeps) {
  let requiredObjects: SchemaObject[] | undefined;
  function expectedObjects(): SchemaObject[] {
    if (requiredObjects) return requiredObjects;
    requiredObjects = describeSchema(fs.readFileSync(INIT_SQL_FILE, 'utf8')).objects;
    return requiredObjects;
  }
  /** Refuse unknown or damaged schemas without changing their contents. */
  function refuseOld(file: string, why: string): never {
    throw Object.assign(new Error(`machine-schema-old: ${path.resolve(file)} ${why}; expected '${MACHINE_SCHEMA}' (user_version ${MACHINE_VERSION}) with its current physical schema; the store has been left unchanged`),
      { code: 'STARCI_MACHINE_SCHEMA_OLD' });
  }
  function checkIdentity(db: SqlDb, file: string): number {
    const version = Number(pragma(db, 'user_version'));
    if (!hasTable(db, 'machine_meta')) refuseOld(file, 'has no machine_meta (user_version '+version+')');
    const schema = db.prepare("SELECT value FROM machine_meta WHERE key='schema'").get()?.value;
    if (schema !== MACHINE_SCHEMA) refuseOld(file, "is schema '"+(schema ?? 'none')+"'");
    if (version !== MACHINE_VERSION && version !== 3) refuseOld(file, 'is user_version '+version);
    return version;
  }
  function checkObjects(db: SqlDb, file: string, expected: SchemaObject[]): void {
    const rows = readSchemaObjects(db), actual = new Map(rows.map(row => [row.type+':'+row.name, row.identity]));
    for (const row of expected) if (actual.get(row.type+':'+row.name) !== row.identity)
      refuseOld(file, 'has a missing or changed '+row.type+" '"+row.name+"'");
    const names = new Set(expected.map(row => row.type+':'+row.name));
    for (const row of rows) if (!names.has(row.type+':'+row.name))
      refuseOld(file, 'has an unexpected '+row.type+" '"+row.name+"'");
  }
  function checkSchema(db: SqlDb, file: string): void {
    if (checkIdentity(db, file) === 3) {
      // Version 3 contains a superset of the retained tables. Validate its complete canonical
      // schema before opening it in place so existing rows remain accessible to older clients.
      const objects = readSchemaObjects(db).map(row => [row.type, row.name, row.identity]);
      if (sha256(JSON.stringify(objects)) !== '4915fc7a0162f876a5429d047919412789a607504ec716680febe13edb50db7f')
        refuseOld(file, 'has a changed version 3 schema');
      return;
    }
    checkObjects(db, file, expectedObjects());
  }
  function createSchema(db: SqlDb, { file, env, now }: { file: string; env: NodeJS.ProcessEnv; now: () => number }): void {
    const sql = fs.readFileSync(INIT_SQL_FILE, 'utf8'), at = now();
    db.exec('BEGIN IMMEDIATE');
    try {
      if (Number(pragma(db, 'user_version')) !== 0 || db.prepare("SELECT 1 FROM sqlite_master WHERE name NOT GLOB 'sqlite_*' LIMIT 1").get()) {
        // Another initializer may have committed while this connection waited for BEGIN; keep its current rows.
        checkSchema(db, file); db.exec('COMMIT'); return;
      }
      db.exec(sql);
      const meta = db.prepare('INSERT INTO machine_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
      for (const [key, value] of Object.entries({ host_id: os.hostname(), schema: MACHINE_SCHEMA, created_at: String(at), blob_root: artifactRoot(env),
        runtime_rev: runtimeRev(), sqlite_version: db.prepare('select sqlite_version() v').get()?.v,
        node_version: process.version, journal_mode: 'wal' })) meta.run(key, String(value));
      // Every controller starts in shadow until the owner switches it.
      for (const controller of CONTROLLERS) {
        db.prepare("INSERT INTO mode_changes(controller,from_mode,to_mode,by,reason,at) VALUES(?,NULL,'shadow','machine-db:init','init',?)").run(controller, at);
        db.prepare("INSERT INTO controller_modes(controller,mode,set_at,set_by) VALUES(?,'shadow',?,'machine-db:init')").run(controller, at);
      }
      db.exec(`PRAGMA user_version=${MACHINE_VERSION}`);
      checkSchema(db, file);
      db.exec('COMMIT');
    } catch (error) { rollbackSchema(db, error); }
  }
  return { checkSchema, createSchema };
}
