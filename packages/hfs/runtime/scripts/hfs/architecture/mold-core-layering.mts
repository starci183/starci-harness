import path from 'node:path';
import type { Node, SourceFile, Statement } from 'typescript';
import { ENTITY_REGISTRY_ROLE, registryImporter } from './entity-registry.mjs';
import { aliasTarget, isRelativeSpecifier, resolveRelative, type Mold, type MoldFile } from './mold-core.mjs';

/**
 * `be-public-surface` `BE_PUBLIC_SURFACE`, the mold of an owner's public surface: exactly one `index.ts` at its root, holding a bounded list
 * of named re-exports; other owners are reached through it and nothing else, and the owner itself is reached relatively.
 */
const CODE = 'BE_PUBLIC_SURFACE';
/** The tiers whose files belong to an owner with a root `index.ts`. */
const OWNER_TIERS: ReadonlySet<string> = new Set(['feature', 'domain', 'platform', 'integrations']);
/** The entity list of a capability: `<owner>/persistence/entities/index.ts` (contexts/code/be/persistence/registry.yaml). */
const ENTITY_LIST = /(?:^|\/)persistence\/entities\/index\.ts$/;

/** The owner directory a file belongs to; a slot whose root is the file itself owns nothing. */
const ownerDirOf = (file: MoldFile, rel: string): string | null => {
  const root = file.hfs.ownerOf(rel);
  return root && root !== rel ? root : null;
};
/** The owner a target path (no extension) reaches: the owner of `<path>/index.ts`, which any file or folder of that owner shares. */
const ownerOfTarget = (file: MoldFile, target: string): string | null => ownerDirOf(file, `${target}/index.ts`);
/** A specifier that names a directory by construction. */
const isBareFolderSpecifier = (specifier: string): boolean => ['.', './', '..', '../'].includes(specifier) || specifier.endsWith('/');

/** Calls `check` for every import and re-export declaration that names a module. */
function onSpecifiers(file: MoldFile, check: (node: Node, specifier: string) => void): (node: Node) => void {
  const { ts } = file;
  return (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      check(node.moduleSpecifier, node.moduleSpecifier.text);
    }
  };
}

/** Whether the file may reach `target` by deep path: it is the entity registry and its slot's `importedBy` names the importer. */
function importsRegistry(file: MoldFile, target: string): boolean {
  const id = file.hfs.slotOf(`${target}.ts`);
  const slot = id ? file.hfs.slot(id) : undefined;
  return slot?.role === ENTITY_REGISTRY_ROLE && registryImporter(null, { ...slot, importedBy: [...(slot.importedBy ?? [])] }, file.rel);
}

const importOwnerEntry: Mold = {
  id: 'import-owner-entry',
  code: CODE,
  judge: (file) => {
    const self = ownerDirOf(file, file.rel);
    return {
      node: onSpecifiers(file, (node, specifier) => {
        if (isRelativeSpecifier(specifier)) {
          if (isBareFolderSpecifier(specifier) || !self) return;
          const target = resolveRelative(file.rel, specifier);
          if (path.posix.basename(target) === 'index' && path.posix.dirname(target) === self) {
            file.report(node, `\`${specifier}\` goes through this owner's own \`index.ts\`. The index is the surface other owners see; inside the owner import the file that declares the symbol, relatively.`);
          }
          return;
        }
        const target = aliasTarget(file, specifier);
        if (target === null) return;
        const owner = ownerOfTarget(file, target);
        if (!owner) {
          // an alias that reaches a tier folder but no owner in it names nothing importable
          if (OWNER_TIERS.has(file.hfs.tierOf(`${target}/index.ts`) ?? '') || OWNER_TIERS.has(file.hfs.tierOf(`${target}.ts`) ?? '')) {
            file.report(node, `\`${specifier}\` names a tier, not an owner. Import an owner's public entry, for example \`@modules/domain/plan\` or \`@features/api/plan\`.`);
          }
          return;
        }
        // reaching one's own owner through its alias is no-self-module-alias's finding
        if (owner === self) return;
        const inside = target === owner ? '' : target.slice(owner.length + 1);
        if (inside !== '' && inside !== 'index' && !importsRegistry(file, target)) {
          file.report(node, `\`${specifier}\` reaches into a file of another owner. Import the owner's public entry (its \`index.ts\`) and export what you need from there.`);
        }
      }),
    };
  },
};

const noSelfModuleAlias: Mold = {
  id: 'no-self-module-alias',
  code: CODE,
  judge: (file) => {
    const self = ownerDirOf(file, file.rel);
    if (!self) return null;
    return {
      node: onSpecifiers(file, (node, specifier) => {
        if (isRelativeSpecifier(specifier)) return;
        const target = aliasTarget(file, specifier);
        if (target !== null && ownerOfTarget(file, target) === self) {
          file.report(node, `\`${specifier}\` reaches this owner through its own public alias. That is the owner talking to itself through its front door: a cycle magnet, and a lie about the boundary - the alias exists to say "this comes from elsewhere". Use a relative import.`);
        }
      }),
    };
  },
};

/** The public-surface width: the file's slot budget, else its tier's owner-slot budget, else a back-end owner default. */
const indexExportBudget = (file: MoldFile): number | undefined =>
  [file.hfs.slotOf(file.rel), `be.${file.hfs.tierOf(file.rel)}`, 'be.domain', 'be.feature']
    .map((id) => (id ? file.hfs.slot(id)?.budget?.['indexExports'] : undefined)).find(Number.isInteger);

/** The names one statement of an index adds to the surface, reporting what is not a named `export { } from` line. */
function indexStatement(file: MoldFile, statement: Statement): number {
  const { ts } = file;
  if (ts.isExportDeclaration(statement) && statement.moduleSpecifier) {
    if (statement.exportClause && ts.isNamedExports(statement.exportClause)) return statement.exportClause.elements.length;
    file.report(statement, `\`${file.base}\` is a public entry and must list explicit named exports. Replace export-star with the symbols this owner exposes.`);
    return 1;
  }
  file.report(statement, 'An owner\'s `index.ts` holds only named `export { } from "./file"` and `export type { } from "./file"` lines. Move this out of the index into the file that owns it and re-export the name.');
  return 0;
}

const noFolderReexport: Mold = {
  id: 'no-folder-reexport',
  code: CODE,
  packages: false,
  judge: (file) => {
    const isIndex = /^index\.[cm]?[jt]sx?$/.test(file.base) && !ENTITY_LIST.test(file.rel);
    return {
      node: onSpecifiers(file, (node, specifier) => {
        if (isBareFolderSpecifier(specifier)) {
          file.report(node, `\`${specifier}\` names a directory, not a file. An owner's public surface is the files call sites actually import - re-exporting a whole folder makes that surface a list nobody reads instead. Export the specific file.`);
        }
      }),
      end: () => {
        if (!isIndex) return;
        const sourceFile: SourceFile = file.sourceFile;
        const owner = ownerDirOf(file, file.rel);
        if (owner && path.posix.dirname(file.rel) !== owner) {
          file.report(sourceFile.statements[0] ?? null, `This \`index.ts\` is not at its owner's root (${owner}). An owner has exactly one \`index.ts\`, the public surface; a nested barrel is a second surface. Delete it and import the files directly, relatively.`);
        }
        const count = sourceFile.statements.reduce((total, statement) => total + indexStatement(file, statement), 0);
        const max = indexExportBudget(file);
        if (max !== undefined && count > max) {
          file.report(sourceFile.statements[0] ?? null, `This public entry exports ${count} names, above the budget of ${max}. An entry that wide is the inside of the owner: split the owner, or export fewer, narrower contracts.`);
        }
      },
    };
  },
};

const noRelativeCapabilityEscape: Mold = {
  id: 'no-relative-capability-escape',
  code: CODE,
  judge: (file) => {
    const self = ownerDirOf(file, file.rel);
    if (!self) return null;
    return {
      node: onSpecifiers(file, (node, specifier) => {
        if (!isRelativeSpecifier(specifier)) return;
        const target = ownerOfTarget(file, resolveRelative(file.rel, specifier));
        if (target && target !== self) {
          file.report(node, `\`${specifier}\` is a relative import that leaves the \`${self}\` owner and reaches \`${target}\`. Cross an owner boundary through the other owner's public entry (its alias), never by walking out with \`../\`.`);
        }
      }),
    };
  },
};

export const LAYERING_MOLDS: readonly Mold[] = [importOwnerEntry, noSelfModuleAlias, noFolderReexport, noRelativeCapabilityEscape];
