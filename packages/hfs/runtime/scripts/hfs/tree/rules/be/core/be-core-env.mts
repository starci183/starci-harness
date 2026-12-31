// be-core-env.mts - who may import a second config path or the process environment (`BE_CONFIG_OWNER`), and which files and imports may hold SQL text
// (`BE_PERSISTENCE_NO_RAW_SQL`): judged by where the file sits.
import type { Judging, TreeRule } from '../../../rule.mjs';
import type { TreeFile } from '../../../side-tree.mjs';
import { capabilityOf, firstStatement, inPlatform, inTestWorld, isDeclarationPath, judgedFiles } from './be-core-shared.mjs';

const PROCESS_MODULES: ReadonlySet<string> = new Set(['process', 'node:process']);
const CONFIG_PACKAGE = /^(?:@nestjs\/config|dotenv)(?:\/|$)/u;
const SQL_TEXT_NAMES: ReadonlySet<string> = new Set(['sql', 'ident', 'SqlText', 'SqlIdent']);

const ENV_MESSAGE = 'The process environment is read outside `EnvSource` of `platform/config`, app `main.ts`, the matching `<app>.env.ts` or the test world. Read app keys through `read<App>Env(env: EnvSource)` and capability keys through `<capability>.config.ts`, then receive typed options here.';

const judgeEnv = ({ ask, report }: Judging, { rel, skeleton }: TreeFile): void => {
  if (isDeclarationPath(rel)) return;
  const isEnvSource = ask.tierOf(rel) === 'platform' && capabilityOf(ask, rel) === 'config' && skeleton.declarations.some(item => item.is === 'class' && item.name === 'EnvSource');
  const entry = ask.appRole(rel)?.entry;
  const may = isEnvSource || inTestWorld(ask, rel) || entry === 'main.ts' || entry === '<app>.env.ts';
  for (const use of skeleton.uses) {
    if ((use.form === 'import' || use.form === 'dynamic' || use.form === 'require') && CONFIG_PACKAGE.test(use.specifier)) report('BE_CONFIG_OWNER', rel, use.at, `\`${use.specifier}\` is a second config path. Configuration is parsed once in \`main.ts\` or \`<app>.env.ts\` by \`platform/config\` typed readers and reaches a module through \`register(options)\`.`);
    if (may || use.form !== 'import' || !PROCESS_MODULES.has(use.specifier)) continue;
    for (const item of use.names ?? []) if (item.name === 'env') report('BE_CONFIG_OWNER', rel, item.at, ENV_MESSAGE);
  }
};

const judgeSql = ({ ask, report }: Judging, { rel, skeleton }: TreeFile): void => {
  const code = 'BE_PERSISTENCE_NO_RAW_SQL';
  if (rel.startsWith('src/tests/world/') || (rel.endsWith('/database.sql.ts') && inPlatform(ask, rel, 'database'))) return;
  for (const use of skeleton.uses) {
    if (use.form !== 'import') continue;
    for (const item of use.names ?? []) {
      if (item.name !== 'default' && item.name !== '*' && SQL_TEXT_NAMES.has(item.name)) report(code, rel, item.at, '`sql`, `ident`, `SqlText` and `SqlIdent` are imported outside the test world. TypeScript holds no SQL text: use an entity on the EntityManager or `callDbFunction`.');
    }
  }
  if (rel.endsWith('.sql.ts')) report(code, rel, firstStatement(skeleton), 'A `*.sql.ts` file outside the test world. Only `src/tests/world` holds SQL text files; a query fragment or a function wrapper is named for what it is (`<name>.columns.ts`, `auth-doors.ts`).');
};

export const BE_CORE_ENV_RULES: readonly TreeRule[] = [{
  codes: ['BE_CONFIG_OWNER', 'BE_PERSISTENCE_NO_RAW_SQL'], sides: ['be'],
  judge(judging) {
    for (const file of judgedFiles(judging.tree)) {
      if (!file.package) judgeEnv(judging, file);
      judgeSql(judging, file);
    }
  },
}];
