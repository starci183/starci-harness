// database-public-schema.mts - `db-migration-public-schema` DB_MIGRATION_PUBLIC_SCHEMA: a migration of a database whose declared schema is not `public` creates or alters
// nothing in schema `public`. The migrate role of a deployed environment owns only the module schemas and PostgreSQL 15+ gives nobody CREATE on
// `public`, so such a migration fails at deploy with `permission denied for schema public`; the check says so before the deploy does.
import { found } from '../read.mjs';
import { migrationDatabase } from './database-constants.mjs';
import { databasesOf } from '../../database/databases.mjs';
import type { Finding, Parsed } from '../rule-types.mjs';

export const DB_MIGRATION_PUBLIC_SCHEMA = 'DB_MIGRATION_PUBLIC_SCHEMA';

const names = (list: Parsed): string[] => (list ?? []).map((item: Parsed) => item?.String?.sval).filter((part: unknown): part is string => typeof part === 'string');
/** The schema a dotted name list is written with (`public.queue` -> public), or null when it is unqualified. */
const schemaOfList = (list: Parsed): string | null => { const parts = names(list); return parts.length > 1 ? parts.at(-2)! : null; };
const nameOfList = (list: Parsed): string => names(list).join('.');
const relationName = (relation: Parsed): string => `${relation?.schemaname}.${relation?.relname}`;

/** One touched object of a statement: what it does, the schema it is written with and its name. Null when the statement touches no named object. */
function touched(type: string, node: Parsed): { verb: string; schema: string | null; name: string } | null {
  const relation = (verb: string, value: Parsed) => (value?.relpersistence === 't' ? null : { verb, schema: value?.schemaname ?? null, name: relationName(value) });
  switch (type) {
    case 'CreateStmt': return relation('creates table', node.relation);
    case 'CreateTableAsStmt': return relation('creates table', node.into?.rel);
    case 'AlterTableStmt': return relation('alters', node.relation);
    case 'IndexStmt': return relation('creates an index on', node.relation);
    case 'CreateTrigStmt': return relation('creates a trigger on', node.relation);
    case 'CreatePolicyStmt': return relation('creates a policy on', node.table);
    case 'ViewStmt': return relation('creates view', node.view);
    case 'CreateSeqStmt': return relation('creates sequence', node.sequence);
    case 'AlterSeqStmt': return relation('alters sequence', node.sequence);
    case 'CompositeTypeStmt': return relation('creates type', node.typevar);
    case 'CreateFunctionStmt': return { verb: 'creates function', schema: schemaOfList(node.funcname), name: nameOfList(node.funcname) };
    case 'CreateEnumStmt': case 'CreateRangeStmt': return { verb: 'creates type', schema: schemaOfList(node.typeName), name: nameOfList(node.typeName) };
    case 'CreateDomainStmt': return { verb: 'creates domain', schema: schemaOfList(node.domainname), name: nameOfList(node.domainname) };
    default: return null;
  }
}

/**
 * Every statement of a migration of a database declared in another schema than `public` that is written against `public.`. A GRANT or REVOKE on the schema
 * and a call of an extension function are no statements of these types, so they stay legal. Only an explicit `public.` counts: an unqualified name lands in
 * the connection's schema, which the app's own `<NAME>_DB_SCHEMA` sets.
 */
export function publicSchemaFindings(analyses: Parsed[], declaration: unknown): Finding[] {
  const schemaOf = new Map(databasesOf(declaration).map((database) => [database.name, database.schema]));
  const findings: Finding[] = [];
  for (const { file, facts } of analyses) {
    const database = migrationDatabase(file);
    const schema = database === null ? undefined : schemaOf.get(database);
    if (schema === undefined || schema === 'public') continue;
    for (const statement of facts?.statements ?? []) {
      const object = touched(statement.type, statement.node);
      if (object === null || object.schema !== 'public') continue;
      const bare = object.name.replace(/^public\./, '');
      findings.push(found(DB_MIGRATION_PUBLIC_SCHEMA, file, `${file}:${statement.line} ${object.verb} ${object.name}, but database "${database}" lives in schema "${schema}"; write ${schema}.${bare} (the migrate role owns only the module schema and PostgreSQL 15+ gives no CREATE on public, so the deploy fails with permission denied for schema public)`, { line: statement.line, database, schema, object: object.name }));
    }
  }
  return findings;
}
