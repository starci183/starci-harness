// be-core-layering.mts - `BE_PUBLIC_SURFACE`: an owner has one `index.ts` at its root holding a bounded list of named re-exports, other owners are reached
// through it and nothing else, and an owner reaches itself relatively.
import path from 'node:path';
import { braceVariants, globExpression } from '../../../lib/glob.mjs';
import type { Ask } from '../ask.mjs';
import type { Judging, TreeRule } from '../rule.mjs';
import type { TreeFile } from '../side-tree.mjs';
import { atOf, placeOf, type At, type Skeleton, type Use } from '../skeleton.mjs';
import { firstStatement, isRelative, judgedFiles, resolveRelative } from './be-core-shared.mjs';

const CODE = 'BE_PUBLIC_SURFACE';
/** The tiers whose files belong to an owner with a root `index.ts`. */
const OWNER_TIERS: ReadonlySet<string> = new Set(['feature', 'domain', 'platform', 'integrations']);
/** The entity list of a capability: `<owner>/persistence/entities/index.ts` (contexts/code/data.md). */
const ENTITY_LIST = /(?:^|\/)persistence\/entities\/index\.ts$/u;

/** The owner folder a file belongs to; a slot whose root is the file itself owns nothing. */
const ownerDirOf = (ask: Ask, rel: string): string | null => {
  const root = ask.ownerOf(rel);
  return root && root !== rel ? root : null;
};
/** The owner a target path (no extension) reaches: the owner of `<path>/index.ts`, which any file or folder of that owner shares. */
const ownerOfTarget = (ask: Ask, target: string): string | null => ownerDirOf(ask, `${target}/index.ts`);
/** A specifier that names a folder by construction. */
const isBareFolder = (specifier: string): boolean => ['.', './', '..', '../'].includes(specifier) || specifier.endsWith('/');

/** Whether the file may reach `target` by deep path: it is the entity registry and its slot's `importedBy` names the importer. */
const importsRegistry = (ask: Ask, rel: string, target: string): boolean => {
  const id = ask.slotOf(`${target}.ts`);
  const slot = id ? ask.slot(id) as { role?: string; importedBy?: readonly string[] } | undefined : undefined;
  return slot?.role === 'entity-registry' && (slot.importedBy ?? []).some(pattern => braceVariants(pattern).some((variant: string) => globExpression(variant).test(rel)));
};

interface Importer extends Judging { readonly rel: string; readonly self: string | null; readonly use: Use }

const judgeOwnerEntry = ({ ask, tree, report, rel, self, use }: Importer): void => {
  const { specifier, at } = use;
  const say = (message: string): void => { report(CODE, rel, at, message); };
  if (isRelative(specifier)) {
    if (isBareFolder(specifier) || !self) return;
    const target = resolveRelative(rel, specifier);
    if (path.posix.basename(target) === 'index' && path.posix.dirname(target) === self) say(`\`${specifier}\` goes through this owner's own \`index.ts\`. The index is the surface other owners see; inside the owner import the file that declares the symbol, relatively.`);
    return;
  }
  const target = tree.aliased(specifier);
  if (target === null) return;
  const owner = ownerOfTarget(ask, target);
  if (!owner) {
    // an alias that reaches a tier folder but no owner in it names nothing importable
    if (OWNER_TIERS.has(ask.tierOf(`${target}/index.ts`) ?? '') || OWNER_TIERS.has(ask.tierOf(`${target}.ts`) ?? '')) say(`\`${specifier}\` names a tier, not an owner. Import an owner's public entry, for example \`@modules/domain/plan\` or \`@features/api/plan\`.`);
    return;
  }
  // reaching one's own owner through its alias is the finding of the self alias
  if (owner === self) return;
  const inside = target === owner ? '' : target.slice(owner.length + 1);
  if (inside !== '' && inside !== 'index' && !importsRegistry(ask, rel, target)) say(`\`${specifier}\` reaches into a file of another owner. Import the owner's public entry (its \`index.ts\`) and export what you need from there.`);
};

const judgeSelfAndEscape = ({ ask, tree, report, rel, self, use }: Importer): void => {
  if (!self) return;
  const { specifier, at } = use;
  if (!isRelative(specifier)) {
    const target = tree.aliased(specifier);
    if (target !== null && ownerOfTarget(ask, target) === self) report(CODE, rel, at, `\`${specifier}\` reaches this owner through its own public alias. That is the owner talking to itself through its front door: a cycle magnet, and a lie about the boundary - the alias exists to say "this comes from elsewhere". Use a relative import.`);
    return;
  }
  const target = ownerOfTarget(ask, resolveRelative(rel, specifier));
  if (target && target !== self) report(CODE, rel, at, `\`${specifier}\` is a relative import that leaves the \`${self}\` owner and reaches \`${target}\`. Cross an owner boundary through the other owner's public entry (its alias), never by walking out with \`../\`.`);
};

/** The public-surface width: the file's slot budget, else its tier's owner-slot budget, else a back-end owner default. */
const exportBudget = (ask: Ask, rel: string): number | undefined => [ask.slotOf(rel), `be.${ask.tierOf(rel) ?? ''}`, 'be.domain', 'be.feature']
  .map(id => (id ? (ask.slot(id) as { budget?: Record<string, number> } | undefined)?.budget?.['indexExports'] : undefined)).find(Number.isInteger);

/** A statement of an index: the names it adds to the surface, or the finding it is. */
interface Statement { readonly at: At; readonly names: number; readonly finding?: 'star' | 'other' }

/** A declaration and an export list keep no place of their statement: a top-level statement starts its line. */
const lineStart = (at: At): At => atOf(placeOf(at).line, 1);

const statementsOf = (skeleton: Skeleton): readonly Statement[] => {
  const named: Statement[] = skeleton.uses.flatMap((use): Statement[] => {
    if (use.form === 'import' || use.form === 'import-equals') return [{ at: use.from, names: 0, finding: 'other' }];
    if (use.form !== 'export') return [];
    return use.names && use.names[0]?.name !== '*' ? [{ at: use.from, names: use.names.length }] : [{ at: use.from, names: 1, finding: 'star' }];
  });
  const others = new Set([...skeleton.declarations, ...(skeleton.lists ?? [])].map(item => lineStart(item.at)));
  if (skeleton.gives) others.add(lineStart(skeleton.gives.at));
  return [...named, ...[...others].map(at => ({ at, names: 0, finding: 'other' as const }))];
};

const judgeIndex = ({ ask, report }: Judging, { rel, skeleton }: TreeFile): void => {
  const base = path.posix.basename(rel);
  if (!/^index\.[cm]?[jt]sx?$/u.test(base) || ENTITY_LIST.test(rel)) return;
  const owner = ownerDirOf(ask, rel);
  if (owner && path.posix.dirname(rel) !== owner) report(CODE, rel, firstStatement(skeleton), `This \`index.ts\` is not at its owner's root (${owner}). An owner has exactly one \`index.ts\`, the public surface; a nested barrel is a second surface. Delete it and import the files directly, relatively.`);
  const statements = statementsOf(skeleton);
  for (const { at, finding } of statements) {
    if (finding === 'star') report(CODE, rel, at, `\`${base}\` is a public entry and must list explicit named exports. Replace export-star with the symbols this owner exposes.`);
    if (finding === 'other') report(CODE, rel, at, 'An owner\'s `index.ts` holds only named `export { } from "./file"` and `export type { } from "./file"` lines. Move this out of the index into the file that owns it and re-export the name.');
  }
  const count = statements.reduce((total, item) => total + item.names, 0);
  const max = exportBudget(ask, rel);
  if (max !== undefined && count > max) report(CODE, rel, firstStatement(skeleton), `This public entry exports ${count} names, above the budget of ${max}. An entry that wide is the inside of the owner: split the owner, or export fewer, narrower contracts.`);
};

export const BE_CORE_LAYERING_RULES: readonly TreeRule[] = [{
  codes: [CODE], sides: ['be'],
  judge(judging) {
    for (const file of judgedFiles(judging.tree)) {
      const { rel, skeleton } = file;
      const self = ownerDirOf(judging.ask, rel);
      for (const use of skeleton.uses) {
        if (use.form !== 'import' && use.form !== 'export') continue;
        const importer: Importer = { ...judging, rel, self, use };
        judgeOwnerEntry(importer);
        judgeSelfAndEscape(importer);
        if (!file.package && isBareFolder(use.specifier)) judging.report(CODE, rel, use.at, `\`${use.specifier}\` names a directory, not a file. An owner's public surface is the files call sites actually import - re-exporting a whole folder makes that surface a list nobody reads instead. Export the specific file.`);
      }
      if (!file.package) judgeIndex(judging, file);
    }
  },
}];
