// The database rules of an app's db/ tree (design 4.2, L02-L09). SQL migrations are parsed with libpg-query through
// database-sql.mts; Git history and generated-type checks are split into bounded sibling modules.
import { found, readJson, readText } from './read.mjs';
import { baselineResetsOf } from './database-reset.mjs';
import { contractReleaseFindings, defaultGit, migrationShapeFindings } from './database-migrations.mjs';
import { attachDoStatements, migrationSetPolicyFindings, sqlAnalysis } from './database-sql.mjs';
import { migrationSetDefinerFindings } from './database-plpgsql.mjs';
import { publicSchemaFindings } from './database-public-schema.mjs';
import { crossSchemaFindings } from './database-cross-schema.mjs';
import { databaseAccessFindings } from './database-access.mjs';
import { roleNameFindings } from './database-role-names.mjs';
import { databasesOf } from '../databases.mjs';
import { migrationSetKeyFindings } from './database-keys.mjs';
import { migrationDatabase, DB_MIGRATION_SHAPE, isActiveMigration, isArchivedMigration } from './database-constants.mjs';
import { grantsFindings } from './database-grants.mjs';
import { byCodeUnit } from '../../lib/list.mjs';
import { eachInOrder } from '../../lib/in-order.mjs';
import { DB_RLS_REQUIRED as RLS_REQUIRED_CODE } from './database-constants.mjs';
import type { Finding, Parsed } from './rule-types.mjs';

/** The schemas the app's tables live in; no schema is exposed to a browser, which reaches data only through the back end. */
const APP_SCHEMAS = new Set(['public']);

/** The schema and name a DROP TABLE statement names, one per dropped table. */
const droppedTableNames = (statement: Parsed): string[] => (statement.type === 'DropStmt' && statement.node?.removeType === 'OBJECT_TABLE'
  ? (statement.node.objects ?? []).map((object: Parsed) => (object?.List?.items ?? []).map((item: Parsed) => item?.String?.sval).filter((name: unknown): name is string => typeof name === 'string')).filter((parts: string[]) => parts.length > 0)
    .map((parts: string[]) => (parts.length > 1 ? `${parts.at(-2)}.${parts.at(-1)}` : `${statement.defaultSchema ?? 'public'}.${parts[0]}`))
  : []);

/**
 * DB_RLS_REQUIRED over the ordered set. A table created without `enable row level security` (or, for a declared definer-owned table, `force row level security`) in its own migration is
 * judged by what the later migrations do: a baseline in the shape a database has today carries no RLS (adopt would see policies the live database lacks) and a later migration adds it, so the
 * table that ends with RLS enabled (and forced, where declared), or is dropped, is no finding. A table that ends without it keeps its finding.
 */
function cumulativeRlsFindings(findings: Finding[], analyses: Parsed[]): Finding[] {
  return findings.filter((finding) => {
    const missing = (finding as { missing?: string }).missing;
    const table = (finding as { table?: string }).table;
    if (finding.code !== RLS_REQUIRED_CODE || (missing !== 'enable' && missing !== 'force') || table === undefined) return true;
    const at = analyses.findIndex((analysis) => analysis.file === finding.path);
    if (at < 0) return true;
    const [schema, name] = table.split('.') as [string, string];
    return !analyses.slice(at + 1).some(({ facts }) => (missing === 'enable' ? facts?.enables : facts?.forces)?.some((event: Parsed) => event.schema === schema && event.name === name)
      || (facts?.statements ?? []).some((statement: Parsed) => droppedTableNames(statement).includes(table)));
  });
}

async function migrationAnalyses({ repoRoot, migrations, exposed, forceRls, findings }: { repoRoot: string; migrations: Parsed; exposed: Parsed; forceRls: Parsed; findings: Finding[] }) {
  const analyses: Parsed[] = [];
  await eachInOrder(migrations, async (file: string) => {
    const text = readText(repoRoot, file);
    if (text === null) {
      findings.push(found(DB_MIGRATION_SHAPE, file, `${file} is not a readable SQL file`, {}));
      return;
    }
    const analysis = await sqlAnalysis({ file, text, exposed, forceRls });
    findings.push(...analysis.findings);
    if (analysis.facts) analyses.push({ file, facts: analysis.facts });
  });
  return analyses;
}

/** The configured roles of the database a migration belongs to (its `db/migrations/<name>/` folder; a flat tree belongs to the first declared database). */
function rolesOfFile(scopes: ReturnType<typeof databasesOf>, file: string) {
  const name = migrationDatabase(file);
  const scope = scopes.find((item) => item.name === name) ?? scopes[0];
  // The cdc role of a database that declares one is a configured role too: a migration may grant to it.
  return scope === undefined ? null : ({ ...scope.roles, ...(scope.cdc === null ? {} : { cdc: scope.cdc.role }) } as typeof scope.roles);
}

/** The access rules (the app role's attributes, grants, policies, forced RLS) of each database's migrations, judged against that database's own app role. */
async function accessByDatabase(analyses: Parsed[], declared: Parsed, scopes: ReturnType<typeof databasesOf>) {
  // No declared database means no configured role: R454 refuses the tree, and no role rule has a name to judge against.
  if (scopes.length === 0) return [];
  const groups = new Map<string, Parsed[]>();
  for (const analysis of analyses) {
    const { app, readonly } = rolesOfFile(scopes, analysis.file) as NonNullable<ReturnType<typeof rolesOfFile>>;
    const key = `${app}\u0000${readonly}`;
    groups.set(key, [...(groups.get(key) ?? []), analysis]);
  }
  const findings = [];
  for (const [key, group] of groups) {
    const [appRole, readonlyRole] = key.split('\u0000');
    findings.push(...await databaseAccessFindings({ analyses: group, exposed: APP_SCHEMAS, db: { ...(declared ?? {}), appRole, readonlyRole } }));
  }
  return findings;
}

/**
 * Judge the db/ tree of one app. Git is injected for deterministic specs; this function starts no
 * database and no Docker process.
 */
export async function checkDatabaseContent({ repoRoot, files, base, git, db }: { repoRoot: string; files: string[]; base?: Parsed; git?: Parsed; db?: Parsed }) {
  const findings: Finding[] = [];
  const declaration = readJson(repoRoot, 'hfs.json');
  const migrations = files.filter(isActiveMigration).sort(byCodeUnit);
  const declared = db === undefined ? declaration?.db : db;
  const scopes = databasesOf(declaration);
  const archived = files.filter(isArchivedMigration);
  const forceRls = new Set((declared?.forceRls ?? []).map((name: string) => (name.includes('.') ? name : `public.${name}`)));
  const unchanged = new Set<string>();
  findings.push(...await migrationShapeFindings({ repoRoot, migrations, archived, git: git ?? defaultGit, base, resets: baselineResetsOf(declared), unchanged }));
  findings.push(...await contractReleaseFindings({ repoRoot, migrations, git: git ?? defaultGit }));

  const analyses = await migrationAnalyses({ repoRoot, migrations, exposed: APP_SCHEMAS, forceRls, findings });
  for (const analysis of analyses) await attachDoStatements(analysis.facts);
  const rls = cumulativeRlsFindings(findings.splice(0), analyses);
  findings.push(...rls);
  findings.push(
    ...migrationSetPolicyFindings(analyses),
    ...migrationSetDefinerFindings(analyses, APP_SCHEMAS),
    ...publicSchemaFindings(analyses, declaration),
    ...crossSchemaFindings(analyses, declaration, repoRoot),
    ...await accessByDatabase(analyses, declared, scopes),
    ...roleNameFindings(analyses, (file) => rolesOfFile(scopes, file), new Set<string>((Array.isArray(declared?.scopeRoles) ? declared.scopeRoles : []).map((entry: Parsed) => entry?.role).filter((role: unknown): role is string => typeof role === 'string')), unchanged),
    ...migrationSetKeyFindings(analyses, APP_SCHEMAS, declared),
    ...grantsFindings({ repoRoot, files, scopes, analyses }),
  );
  return findings;
}
