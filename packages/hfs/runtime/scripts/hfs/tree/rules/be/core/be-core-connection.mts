// be-core-connection.mts - `BE_CONNECTION_DUPLICATE`: one connection per database and one named injector for it, judged by what is declared and registered
// outside function bodies.
import type { Ask } from '../../../ask.mjs';
import type { Judging, TreeRule } from '../../../rule.mjs';
import type { TreeFile } from '../../../side-tree.mjs';
import { atOf, placeOf, type At, type Declaration, type Value, type Written } from '../../../skeleton.mjs';
import { decoratorsIn, inCli, inPlatform, inTestWorld, judgedFiles, walkValues } from './be-core-shared.mjs';

const CODE = 'BE_CONNECTION_DUPLICATE';
const INJECTOR = 'InjectEntityManagerOf';
const RAW_CALLS: ReadonlySet<string> = new Set(['InjectEntityManager', 'InjectDataSource', 'getEntityManagerToken']);
/** How far an alias of an injector's type is followed. */
const DEEPEST = 4;

const isManager = (ask: Ask, rel: string, type: Written | undefined): boolean => ask.origins(rel, type).some(item => item.module === 'typeorm' && item.name === 'EntityManager');

/** Whether a written type is a `TypedParameterDecorator<EntityManager>` of `platform/composition`, through aliases. */
const isManagerDecorator = (ask: Ask, rel: string, type: Written | undefined, depth = 0): boolean => {
  if (type?.is !== 'name' || depth > DEEPEST) return false;
  const found = ask.origin(rel, type.name);
  if (!found) return false;
  if (ask.isPlatform([found], 'TypedParameterDecorator', 'composition')) return isManager(ask, rel, type.args?.[0]);
  const alias = found.declarations.find(item => item.is === 'type');
  return alias?.is === 'type' && found.file !== null && isManagerDecorator(ask, found.file, alias.type, depth + 1);
};

/** The result a callee is declared to give. */
const declaredResult = (declarations: readonly Declaration[]): Written | undefined => {
  for (const item of declarations) {
    if (item.is === 'function') return item.result;
    if (item.is === 'variable' && item.value?.is === 'function') return item.value.result;
  }
  return undefined;
};

/** `injector<EntityManager>(token)`: the generic builder of `platform/composition`, its type argument written. */
const isBuiltManagerDecorator = (ask: Ask, rel: string, value: Value | undefined): boolean => {
  if (value?.is !== 'call' || value.of.is !== 'name' || !isManager(ask, rel, value.types?.[0])) return false;
  const found = ask.origin(rel, value.of.name);
  const result = found ? declaredResult(found.declarations) : undefined;
  return result?.is === 'name' && Boolean(found?.file) && ask.isPlatform([ask.origin(found?.file ?? rel, result.name)], 'TypedParameterDecorator', 'composition');
};

/** Whether what a declaration says of itself makes it an injector of an `EntityManager`. */
const isManagerInjector = (ask: Ask, rel: string, item: Declaration): boolean => {
  if (item.is === 'function') return isManagerDecorator(ask, rel, item.result);
  if (item.is !== 'variable') return false;
  if (isManagerDecorator(ask, rel, item.type) || isBuiltManagerDecorator(ask, rel, item.value)) return true;
  return item.value?.is === 'function' && (isManagerDecorator(ask, rel, item.value.result) || isBuiltManagerDecorator(ask, rel, item.value.gives));
};

const isNamedInjector = (ask: Ask, rel: string, name: string): boolean => {
  const found = ask.origin(rel, name);
  const file = found?.file;
  return Boolean(file && found.declarations.some(item => isManagerInjector(ask, file, item)));
};

const judgeInjectors = (judging: Judging, { rel, skeleton }: TreeFile, isOwnFile: boolean): void => {
  const { ask, report } = judging;
  const say = (name: string, at: At): void => {
    if (isOwnFile && name === INJECTOR) return;
    report(CODE, rel, at, `\`${name}\` is an EntityManager injector that is not \`InjectEntityManagerOf\` of \`platform/database/database.decorators.ts\`. A capability- or feature-specific injector, a second injector for one database and an alias are all a second door to the same database: use \`InjectEntityManagerOf("<database>")\` with a database declared in \`hfs.json\`.`);
  };
  for (const item of skeleton.declarations) {
    const isBound = item.is === 'function' || (item.is === 'variable' && item.of === undefined && (item.value?.is === 'function' || item.value?.is === 'call'));
    if (isBound && isManagerInjector(ask, rel, item)) say(item.name, item.at);
  }
  // re-exporting the injector under its own name is the owner's public surface; an alias is a second injector
  for (const item of skeleton.lists ?? []) if (item.as !== INJECTOR && item.as !== item.name && isNamedInjector(ask, rel, item.name)) say(item.as, item.at);
  for (const use of skeleton.uses) {
    if (use.form !== 'export') continue;
    for (const item of use.names ?? []) {
      const found = item.as === INJECTOR ? null : ask.origins(rel, { is: 'import', specifier: use.specifier, name: item.name })[0];
      if (found?.file && found.declarations.some(entry => isManagerInjector(ask, found.file as string, entry))) say(item.as, item.at);
    }
  }
};

const rawMessage = (name: string): string => `\`${name}\` is called here. A database is reached only through \`InjectEntityManagerOf("<name>")\`: \`${name}\` is written in \`platform/database/database.decorators.ts\`, the cli app and the test database fixture, and nowhere else. Inject the shared EntityManager with \`InjectEntityManagerOf("<database>")\`.`;
const registrationMessage = (what: string): string => `\`${what}\` builds a connection outside the platform database capability and the cli app. A connection is registered once, in \`platform/database\`; the cli app builds its \`DataSource\` from the same \`parseDatabaseConfig(env, name)\`.`;

/** The name of `@nestjs/typeorm` a call reaches for a raw connection. */
const rawName = (ask: Ask, rel: string, called: string): string | null => {
  const found = ask.origin(rel, called);
  return found?.module === '@nestjs/typeorm' && RAW_CALLS.has(found.name) ? found.name : null;
};

const judgeCalls = ({ ask, report }: Judging, { rel, skeleton }: TreeFile, mayRawInject: boolean, mayBuild: boolean): void => {
  for (const { decorator } of decoratorsIn(skeleton)) {
    const name = decorator.args && !mayRawInject ? rawName(ask, rel, decorator.name) : null;
    // the finding stands on the call, one column past the `@`
    const { line, column } = placeOf(decorator.at);
    if (name) report(CODE, rel, atOf(line, column + 1), rawMessage(name));
  }
  walkValues(skeleton, ({ value }) => {
    if ((value.is !== 'call' && value.is !== 'new') || value.of.is !== 'name') return;
    const written = value.of.name;
    if (value.is === 'new') {
      const found = ask.origin(rel, written);
      if (found?.name === 'DataSource' && found.module === 'typeorm' && !mayBuild && !inTestWorld(ask, rel)) report(CODE, rel, value.at, registrationMessage('new DataSource(...)'));
      return;
    }
    const raw = rawName(ask, rel, written);
    if (raw) {
      if (!mayRawInject) report(CODE, rel, value.at, rawMessage(raw));
      return;
    }
    const [module, method, more] = written.split('.');
    if (more !== undefined || (method !== 'forRoot' && method !== 'forRootAsync') || mayBuild) return;
    const found = ask.origin(rel, module ?? '');
    if (found?.name === 'TypeOrmModule' && found.module === '@nestjs/typeorm') report(CODE, rel, value.at, registrationMessage(`TypeOrmModule.${method}`));
  });
};

export const BE_CORE_CONNECTION_RULES: readonly TreeRule[] = [{
  codes: [CODE], sides: ['be'],
  judge(judging) {
    const { ask, tree } = judging;
    for (const file of judgedFiles(tree)) {
      const { rel } = file;
      const base = rel.slice(rel.lastIndexOf('/') + 1);
      const inDatabase = inPlatform(ask, rel, 'database');
      const isDecoratorsFile = inDatabase && base === 'database.decorators.ts';
      judgeInjectors(judging, file, isDecoratorsFile);
      judgeCalls(judging, file, isDecoratorsFile || inCli(ask, rel) || (ask.slotOf(rel) === 'be.tests.fixtures' && base === 'database.ts'), inDatabase || inCli(ask, rel));
    }
  },
}];
