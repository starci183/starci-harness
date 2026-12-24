// The managed sign-in entities (slot be.identity.sign-in) read the schema of the database that holds them from hfs.json `databases`
// (contexts/code/be/database/names.yaml): `identity`, else `core`. The proof is the SQL TypeORM writes for the rendered entities, over a connection that names
// another schema and no search_path, so only the table name the entity states can make it pass.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { DataSource } from 'typeorm';
import { renderTargets } from '../managed/index.mjs';
import { PRESETS, appOf, type AppDeclaration } from './helpers/hfs-cli-fixture.mjs';

const require = createRequire(import.meta.url);
const ENTITIES = 'be/src/modules/domain/identity/persistence/entities/';
const TABLES = ['identity_attempts', 'identity_email_tokens', 'identity_refresh_tokens', 'identity_sessions'];

const ONE_SCHEMA = appOf();
const SPLIT: AppDeclaration = {
  ...appOf({ be: { apps: [{ name: 'core', kind: 'api' }, { name: 'identity-api', kind: 'api' }] } }),
  databases: { identity: { schema: 'accounts', apps: ['identity-api'] }, core: { schema: 'public', apps: ['core'] } },
};

const entityFiles = (declaration: unknown): Map<string, string> => new Map(renderTargets(declaration, PRESETS)
  .filter((target) => target.path.startsWith(ENTITIES)).map((target) => [target.path.slice(ENTITIES.length), target.content]));

type EntityClass = new () => object;

/** The entity classes of the rendered files, loaded as the app compiles them. */
function entitiesOf(files: Map<string, string>): EntityClass[] {
  const loaded = new Map<string, Record<string, unknown>>();
  const load = (file: string): Record<string, unknown> => {
    const known = loaded.get(file);
    if (known) return known;
    const exports: Record<string, unknown> = {};
    loaded.set(file, exports);
    const { outputText } = ts.transpileModule(files.get(file) as string, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true, useDefineForClassFields: false } });
    new Function('exports', 'require', outputText)(exports, (name: string) => (name.startsWith('./') ? load(`${path.posix.normalize(name)}.ts`) : require(name)));
    return exports;
  };
  return load('index.ts').identityEntities as EntityClass[];
}

/** The statements TypeORM writes for each entity (select, insert, update, delete), without a connection. */
async function statementsOf(declaration: unknown): Promise<string[]> {
  const entities = entitiesOf(entityFiles(declaration));
  const source = new DataSource({ type: 'postgres', url: 'postgresql://nobody@127.0.0.1:1/none', schema: 'elsewhere', entities });
  await (source as unknown as { buildMetadatas(): Promise<void> }).buildMetadatas(); // reason: protected in TypeORM; initialize() would open a connection
  return entities.flatMap((entity) => [
    source.createQueryBuilder(entity, 'row').getQuery(),
    source.createQueryBuilder().insert().into(entity).values({}).getQuery(),
    source.createQueryBuilder().update(entity).set({ [String(source.getMetadata(entity).primaryColumns[0]?.propertyName)]: 'x' }).getQuery(),
    source.createQueryBuilder().delete().from(entity).getQuery(),
  ]);
}

const tablesIn = (statements: string[]): string[] => [...new Set(statements.map((sql) => /(?:FROM|INTO|UPDATE) ("[^"]+"(?:\."[^"]+")?)/u.exec(sql)?.[1] ?? sql))].sort();

test('an app whose identity database has its own schema reads and writes the sign-in tables of that schema', async () => {
  assert.deepEqual(tablesIn(await statementsOf(SPLIT)), TABLES.map((table) => `"accounts"."${table}"`));
  for (const [file, text] of entityFiles(SPLIT)) assert.doesNotMatch(text, /public/u, file);
});

test('an app on one schema keeps the sign-in tables of `public`', async () => {
  assert.deepEqual(tablesIn(await statementsOf(ONE_SCHEMA)), TABLES.map((table) => `"public"."${table}"`));
  assert.match(entityFiles(ONE_SCHEMA).get('identity-session.entity.ts') ?? '', /@Entity\(\{ schema: "public", name: "identity_sessions" \}\)\n\/\*\* One device session, mapped from public\.identity_sessions /u);
});

test('an app without a database `identity` follows the schema its `core` declares', async () => {
  const declaration = { ...ONE_SCHEMA, databases: { core: { schema: 'shop', apps: ['core'] } } };
  assert.deepEqual(tablesIn(await statementsOf(declaration)), TABLES.map((table) => `"shop"."${table}"`));
});
