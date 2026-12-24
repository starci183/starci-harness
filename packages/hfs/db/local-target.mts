// local-target.mts - `--env <dev env>` of the `starci app db` verbs that read or write one database (adopt, migrate): the database of the
// environment's own local stack (a docker-compose environment, contexts/project/dev-stack/dev-database.yaml), reached the way `starci app stack up` reaches it. Its custody is
// opened in memory, the owner role's connection string is built from it and never printed, and psql runs inside the running db service's container
// (STARCI_DB_CONTAINER), so neither a URL in the shell nor a PostgreSQL client on the host is needed. The databases the unit holds (`database.holds`, else every declared
// one) live in that one database, each in its own schema and ledger; another is refused. A deployed environment is never reached this way: its database is named by --db-url-env.
import { refusal } from '../stack/errors.mjs';
import { firstLine } from '../stack/context.mjs';
import { dbTarget } from './postgres.mjs';
import type { DbTarget } from './postgres.mjs';
import type { DatabaseScope } from '../runtime/scripts/hfs/databases.mjs';
import type { VerbContext } from '../release/index.mjs';

/** The variable the local target's URL travels in, inside this process only. */
const LOCAL_URL_ENV = 'DATABASE_URL';

/** The database of the local stack of environment `env`, reached as the migrator of `scope` (default: the database the environment's URL key serves; refuses an environment that is no docker-compose dev environment, or whose db service is down). */
export async function localDatabaseTarget(ctx: VerbContext, env: string, scope?: DatabaseScope): Promise<DbTarget> {
  const { loadLocalConfig } = await import('../stack/local-config.mjs');
  const { openCustody } = await import('../stack/local-custody.mjs');
  const { compose, databaseUrl } = await import('../stack/local-run.mjs');
  const { heldDatabase } = await import('../stack/local-roles.mjs');
  const local = loadLocalConfig({ repoRoot: ctx.cwd, env });
  const database = local.database;
  if (!database) throw refusal('DB_LOCAL_NO_DATABASE', `environments.${env}.local declares no database: --env reaches the database the local stack runs`);
  // Only a database the unit holds (`database.holds`, else every declared one) is reached: another lives in another unit's database component.
  if (scope !== undefined) heldDatabase(local, scope.name);
  const custody = openCustody(ctx, local);
  const url = databaseUrl(local, custody, 'migrator', scope);
  if (url === null) throw refusal('DB_LOCAL_NO_DATABASE', `the custody of ${env} holds no ${database.password.key}: starci app secret init --env ${env} --execute`);
  const container = firstLine((await compose(ctx, local, ['ps', '-q', database.service])).stdout);
  if (!container) throw refusal('DB_LOCAL_DOWN', `the ${database.service} service of ${env} is not running: starci app stack up --env ${env} --only ${database.service} --execute starts it alone`);
  const target = dbTarget({ ...ctx, env: { ...ctx.env, [LOCAL_URL_ENV]: url, STARCI_DB_CONTAINER: container } }, LOCAL_URL_ENV);
  return { ...target, how: `the ${env} stack's database ${database.name} as ${scope?.roles.migrator ?? 'its migrator'}, inside container ${container.slice(0, 12)}` };
}

/** The databases the local stack of environment `env` holds (`database.holds`, else every declared one), in their order. */
export async function localHeldScopes(ctx: VerbContext, env: string): Promise<DatabaseScope[]> {
  const { loadLocalConfig } = await import('../stack/local-config.mjs');
  const { localDatabases } = await import('../stack/local-roles.mjs');
  return localDatabases(loadLocalConfig({ repoRoot: ctx.cwd, env }));
}
