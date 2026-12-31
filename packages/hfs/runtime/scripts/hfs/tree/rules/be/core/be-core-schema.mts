// be-core-schema.mts - an entity file declares a schema and nothing of a transport (`BE_ENTITY_IN_CONTRACT`), and DDL text stays between the declared renderers
// and the cli (`BE_SCHEMA_AUTHORITY`).
import path from 'node:path';
import type { Judging, TreeRule } from '../../../rule.mjs';
import type { SideTree, TreeFile } from '../../../side-tree.mjs';
import type { Use } from '../../../skeleton.mjs';
import { inCli, isDeclarationPath, isRelative, judgedFiles, resolveRelative } from './be-core-shared.mjs';

const DATABASE_CLIENTS: readonly string[] = ['typeorm', '@nestjs/typeorm', 'pg', 'pg-promise', 'postgres', 'slonik', 'knex', 'kysely', 'mysql2', 'better-sqlite3', 'drizzle-orm'];

const judgeContract = ({ report }: Judging, { rel, skeleton }: TreeFile): void => {
  if (!rel.endsWith('.entity.ts')) return;
  for (const use of skeleton.uses) {
    if (use.form === 'import' && /^(?:@nestjs\/graphql|class-validator)(?:\/|$)/u.test(use.specifier)) report('BE_ENTITY_IN_CONTRACT', rel, use.at, `An entity file imports \`${use.specifier}\`. An entity is a schema declaration only: GraphQL types and validators belong to the transport's own DTOs, never to the entity.`);
  }
};

/** Whether an app-relative path matches a declared renderer path, a `*` only in the file name. */
const matchesRenderer = (rel: string, patterns: readonly string[]): boolean => patterns.some(pattern => {
  const cut = pattern.lastIndexOf('/');
  if (rel.slice(0, cut + 1) !== pattern.slice(0, cut + 1)) return false;
  const name = pattern.slice(cut + 1).split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/gu, String.raw`\$&`)).join('[^/]*');
  return new RegExp(`^${name}$`, 'u').test(rel.slice(cut + 1));
});

/** The file a specifier leads to, a root package included: by its path from the side, or by the name of the package. */
const leadTo = (tree: SideTree, from: string, specifier: string): string | null => {
  const found = tree.lead(from, specifier);
  if (found !== null) return found;
  let target: string | null = isRelative(specifier) ? resolveRelative(from, specifier) : null;
  const pkg = (tree.config.rootPackages ?? []).find(item => specifier === item.name || specifier.startsWith(`${item.name}/`));
  if (target === null && pkg) target = path.posix.join(path.posix.relative(tree.config.root.replaceAll('\\', '/'), pkg.root.replaceAll('\\', '/')), 'src', specifier.slice(pkg.name.length));
  if (target === null) return null;
  return [target, `${target}.ts`, `${target}/index.ts`].find(file => tree.sources.has(file)) ?? null;
};

/** The file that declares a name a file exports, lists and stars followed. */
const declarerOf = (tree: SideTree, file: string, name: string, seen: Set<string>): string | null => {
  const skeleton = tree.sources.get(file)?.skeleton;
  if (!skeleton || seen.has(`${file}\0${name}`)) return null;
  seen.add(`${file}\0${name}`);
  if (skeleton.declarations.some(item => item.name === name && item.exported !== undefined)) return file;
  const through = (specifier: string, wanted: string): string | null => {
    const target = leadTo(tree, file, specifier);
    return target === null ? null : declarerOf(tree, target, wanted, seen);
  };
  const local = skeleton.lists?.find(item => item.as === name)?.name;
  if (local !== undefined) {
    if (skeleton.declarations.some(item => item.name === local)) return file;
    const imported = skeleton.uses.flatMap(use => (use.form === 'import' ? (use.names ?? []).filter(item => item.as === local).map(item => ({ use, item })) : []))[0];
    return imported ? through(imported.use.specifier, imported.item.name) : null;
  }
  for (const use of skeleton.uses) {
    if (use.form !== 'export') continue;
    const passed = use.names?.find(item => item.as === name);
    const found = passed ? through(use.specifier, passed.name) : use.names ? null : through(use.specifier, name);
    if (found !== null) return found;
  }
  return null;
};

/** Every name a file exports, stars followed. */
const namesOf = (tree: SideTree, file: string, seen: Set<string>): readonly string[] => {
  const skeleton = tree.sources.get(file)?.skeleton;
  if (!skeleton || seen.has(file)) return [];
  seen.add(file);
  return [
    ...skeleton.declarations.filter(item => item.exported !== undefined).map(item => item.name),
    ...(skeleton.lists ?? []).map(item => item.as),
    ...skeleton.uses.filter(use => use.form === 'export').flatMap(use => {
      if (use.names) return use.names.map(item => item.as);
      const target = leadTo(tree, file, use.specifier);
      return target === null ? [] : namesOf(tree, target, seen);
    }),
  ];
};

/** The names a declaration takes of a module; null when the whole module is taken, empty when it names types only. */
const takenNames = (use: Use): readonly string[] | null => {
  const names = use.names;
  if (use.form === 'export') {
    // a type-only star re-export of the whole module is judged; a list of types only is not
    if (!names || names[0]?.name === '*') return null;
    return names.every(item => item.typeOnly) ? [] : names.map(item => item.name);
  }
  if (!names) return [];
  if (!use.runtime) return [];
  return names.some(item => item.name === '*') ? null : names.filter(item => !item.typeOnly).map(item => item.name);
};

const judgeSchema = ({ ask, tree, report }: Judging, { rel, skeleton }: TreeFile): void => {
  const patterns = ((ask.params as unknown as { ddlRenderers?: readonly { path: string }[] }).ddlRenderers ?? []).map(item => item.path);
  if (!patterns.length) return;
  const code = 'BE_SCHEMA_AUTHORITY';
  const inPackage = rel.startsWith('../') || rel.startsWith('packages/');
  const isRenderer = matchesRenderer(rel.replace(/^\.\.\//u, ''), patterns);
  const mayReach = isRenderer || inPackage || inCli(ask, rel);
  for (const use of skeleton.uses) {
    if (use.form !== 'import' && use.form !== 'export') continue;
    if (isRenderer && use.form === 'import' && DATABASE_CLIENTS.some(client => use.specifier === client || use.specifier.startsWith(`${client}/`))) report(code, rel, use.from, `A declared DDL renderer imports \`${use.specifier}\`, a database client. A renderer only builds DDL text and returns it; the cli writes it as a new migration file and the migrate command runs it.`);
    if (mayReach) continue;
    const taken = takenNames(use);
    const target = taken?.length === 0 ? null : leadTo(tree, rel, use.specifier);
    if (target === null) continue;
    const first = (taken ?? namesOf(tree, target, new Set())).find(name => {
      const file = declarerOf(tree, target, name, new Set());
      return file !== null && file.startsWith('../packages/') && matchesRenderer(file.slice('../'.length), patterns);
    });
    if (first !== undefined) report(code, rel, use.from, `\`${first}\` is declared in a DDL renderer (hfs.json sides.be.ddlRenderers) and this file is neither the cli nor a root package. DDL text is rendered by the cli entities command and written as a new migration file, never reached from run-time code.`);
  }
};

export const BE_CORE_SCHEMA_RULES: readonly TreeRule[] = [{
  codes: ['BE_ENTITY_IN_CONTRACT', 'BE_SCHEMA_AUTHORITY'], sides: ['be'],
  judge(judging) {
    for (const file of judgedFiles(judging.tree)) {
      if (isDeclarationPath(file.rel)) continue;
      judgeContract(judging, file);
      judgeSchema(judging, file);
    }
  },
}];
