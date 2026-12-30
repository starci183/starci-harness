import path from 'node:path';
import type { ClassElement, ClassLikeDeclaration, FunctionLikeDeclaration, Identifier, Node, TypeNode } from 'typescript';
import { isSpecPath } from './mold-sources.mjs';
import { isName, bare, aliasTarget, isRelativeSpecifier, originsAt, resolveRelative, specifierOf, type Mold, type MoldFile } from './mold-core.mjs';
import { inCli, inTestWorld, mayHoldEntityManager } from './mold-core-data.mjs';

/**
 * The molds of ownership: who may import a raw infrastructure library (`be-infra-owner`), a sibling service app (`be-service-isolation`), hold persistence in a
 * class of its own (`be-unnamed-data-access`), or carry the name of a test double in production source (`be-source-form`).
 */
const SLOT_OWNER = 'slot:';

// -- `be-infra-owner`: infra-import-owner -----------------------------------------------------------------------

/** The longest key of the table a specifier is, or is a subpath of; a `node:` builtin also by its bare name. */
function keyOf(table: Readonly<Record<string, readonly string[]>>, specifier: string): string | null {
  const variants = [specifier, specifier.startsWith('node:') ? specifier.slice(5) : `node:${specifier}`];
  const keys = variants.flatMap((variant) => Object.keys(table).filter((key) => variant === key || variant.startsWith(`${key}/`)));
  return keys.reduce<string | null>((best, key) => (best === null || key.length > best.length ? key : best), null);
}

/** Whether an identifier reads a value the file does not declare itself: a global of the runtime. */
function isGlobalRead(file: MoldFile, node: Identifier): boolean {
  const { ts } = file;
  const parent = node.parent;
  if ((ts.isPropertyAccessExpression(parent) && parent.name === node) || ts.isQualifiedName(parent) || ts.isTypeReferenceNode(parent) || ts.isExpressionWithTypeArguments(parent) && ts.isHeritageClause(parent.parent) && parent.parent.token === ts.SyntaxKind.ImplementsKeyword) return false;
  if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent) || ts.isImportClause(parent) || ts.isNamespaceImport(parent) || ts.isBindingElement(parent) && parent.propertyName === node) return false;
  if ((parent as { name?: Node }).name === node && !ts.isShorthandPropertyAssignment(parent)) return false;
  const symbol = ts.isShorthandPropertyAssignment(parent) ? file.checker.getShorthandAssignmentValueSymbol(parent) : file.checker.getSymbolAtLocation(node);
  return !(symbol?.declarations ?? []).some((declaration) => declaration.getSourceFile() === file.sourceFile);
}

const infraImportOwner: Mold = {
  id: 'infra-import-owner',
  code: 'BE_INFRA_OWNER',
  packages: false,
  judge: (file) => {
    const { ts } = file;
    const table = file.hfs.params['infraOwners'] as Readonly<Record<string, readonly string[]>>;
    const root = file.hfs.ownerOf(file.rel);
    const here = root === null ? null : root.split('/').slice(-2).join('/');
    const isWorld = inTestWorld(file, file.rel);
    const check = (node: Node, name: string, key: string): void => {
      const owners = Object.hasOwn(table, key) ? table[key] : undefined;
      if (!owners) return;
      const owned = owners.some((owner) => (owner.startsWith(SLOT_OWNER) ? file.hfs.slotOf(file.rel) === owner.slice(SLOT_OWNER.length) : owner === here));
      if (owned || (isWorld && owners.length > 0 && !owners.includes('platform/logging'))) return;
      if (owners.length === 0) {
        file.report(node, `\`${name}\` is not used in a back end: its job belongs to another owner's port (config through the typed \`<c>.config.ts\`, events through \`eventBus.publish(event, tx)\` of \`platform/event-bus\`, schedules and background jobs through a queue's BullMQ job scheduler of \`platform/queue\`, a model call through the LangChain client of \`integrations/ai\` and the ai-router gateway, an agent loop in the agent runtime). Remove it.`);
      } else {
        const labels = owners.map((owner) => (owner.startsWith(SLOT_OWNER) ? `the \`${owner.slice(SLOT_OWNER.length)}\` slot` : `\`${owner}\``)).join(', ');
        file.report(node, `\`${name}\` is owned by ${labels}. Use that capability's port (injected with its \`Inject*()\` decorator) instead of the raw library, or move this code into the owner.`);
      }
    };
    return {
      node: (node) => {
        const specifier = specifierOf(ts, node);
        if (specifier) {
          const key = keyOf(table, specifier.value);
          if (key !== null) check(specifier.node, specifier.value, key);
        }
        if (ts.isPropertyAccessExpression(node) && isName(ts, node.expression, 'globalThis') && Object.hasOwn(table, node.name.text)) {
          check(node, `globalThis.${node.name.text}`, node.name.text);
        }
        if (ts.isIdentifier(node) && Object.hasOwn(table, node.text) && isGlobalRead(file, node)) check(node, node.text, node.text);
      },
    };
  },
};

// -- `be-service-isolation`: service-isolation -----------------------------------------------------------------------

const serviceIsolation: Mold = {
  id: 'service-isolation',
  code: 'BE_SERVICE_ISOLATION',
  judge: (file) => {
    const { ts } = file;
    const isAppSlot = (rel: string): boolean => Boolean(file.hfs.slotOf(rel)?.startsWith('be.app.'));
    const self = isAppSlot(file.rel) ? file.hfs.ownerOf(file.rel) : null;
    if (!self) return null;
    return {
      node: (node) => {
        const specifier = specifierOf(ts, node);
        // `require` is not an import of this rule
        if (!specifier || (ts.isCallExpression(node) && node.expression.kind !== ts.SyntaxKind.ImportKeyword) || ts.isImportEqualsDeclaration(node)) return;
        const target = isRelativeSpecifier(specifier.value) ? resolveRelative(file.rel, specifier.value) : aliasTarget(file, specifier.value);
        if (!target) return;
        const reached = [`${target}.ts`, `${target}/index.ts`].find(isAppSlot);
        const other = reached ? file.hfs.ownerOf(reached) : null;
        if (!other || other === self) return;
        const name = (root: string): string => path.posix.basename(path.posix.dirname(root));
        file.report(specifier.node, `\`${specifier.value}\` reaches into the service app \`${name(other)}\` from \`${name(self)}\`. Services share only the \`src\` libraries; call the sibling through its API client or consume its events through the vendored contract (\`be/contracts/${name(other)}/\`).`);
      },
    };
  },
};

// -- `be-unnamed-data-access`: no-repository-class ----------------------------------------------------------------------

const PERSISTENCE_TYPES: ReadonlySet<string> = new Set(['EntityManager', 'Repository', 'TreeRepository', 'MongoRepository', 'DataSource', 'QueryRunner']);

const persistenceTypeOf = (file: MoldFile, annotation: TypeNode | undefined): string | null =>
  (annotation ? originsAt(file, annotation).find((entry) => entry.module === 'typeorm' && PERSISTENCE_TYPES.has(entry.name))?.name ?? null : null);

/** The first member of a class that holds, takes or returns a persistence type. */
function persistenceMember(file: MoldFile, node: ClassLikeDeclaration): { member: ClassElement; type: string } | null {
  const { ts } = file;
  for (const member of node.members) {
    if (ts.canHaveModifiers(member) && ts.getModifiers(member)?.some((modifier) => modifier.kind === ts.SyntaxKind.AbstractKeyword)) continue;
    if (ts.isPropertyDeclaration(member)) {
      const type = persistenceTypeOf(file, member.type);
      if (type) return { member, type };
    } else if (ts.isMethodDeclaration(member) || ts.isConstructorDeclaration(member) || ts.isGetAccessorDeclaration(member) || ts.isSetAccessorDeclaration(member)) {
      const type = [...member.parameters.map((parameter) => parameter.type), member.type].map((annotation) => persistenceTypeOf(file, annotation)).find(Boolean);
      if (type) return { member, type };
    }
  }
  return null;
}

const noRepositoryClass: Mold = {
  id: 'no-repository-class',
  code: 'BE_UNNAMED_DATA_ACCESS',
  judge: (file) => {
    const { ts, rel } = file;
    if (mayHoldEntityManager(file, rel) || inCli(file, rel) || inTestWorld(file, rel) || file.hfs.slotOf(rel)?.startsWith('be.tests.')) return null;
    const checkFunction = (fn: FunctionLikeDeclaration, id: Identifier): void => {
      if (persistenceTypeOf(file, fn.parameters[0]?.type) !== 'EntityManager') return;
      file.report(id, `\`${id.text}\` is exported and takes an \`EntityManager\` as its first parameter: a statement module is a repository without a class. Put the SQL text in \`<name>.sql.ts\` and run it with \`this.entityManager.query(...)\` from the capability \`*.service.ts\` or the application \`*.handler.ts\`; only \`platform/database\`, the cli (\`apps/cli\`, \`src/features/cli\`) and \`src/tests\` take a manager in a free function.`);
    };
    const exported = (node: Node): boolean => {
      const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) ?? [] : [];
      return modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) && !modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword);
    };
    return {
      node: (node) => {
        if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
          const found = persistenceMember(file, node);
          if (!found) return;
          const member = ts.isConstructorDeclaration(found.member) ? 'constructor' : found.member.name && ts.isIdentifier(found.member.name) ? found.member.name.text : 'a member';
          file.report(node.name ?? node, `\`${node.name?.text ?? 'this class'}\` takes or holds a \`${found.type}\` in \`${member}\` but is not an application handler, a domain service or a platform persistence capability. A class wrapping the manager per entity is a repository whatever it is called: it hides which connection and transaction a call runs in and cannot be unit-tested with a token double. Move the queries into the handler or the domain service that owns the use, and call the injected EntityManager directly.`);
        } else if (ts.isFunctionDeclaration(node) && node.name && exported(node)) {
          checkFunction(node, node.name);
        } else if (ts.isVariableStatement(node) && exported(node)) {
          for (const entry of node.declarationList.declarations) {
            const fn = entry.initializer && bare(ts, entry.initializer);
            if (ts.isIdentifier(entry.name) && fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))) checkFunction(fn, entry.name);
          }
        }
      },
    };
  },
};

// -- `be-source-form`: no-test-double-in-source -----------------------------------------------------------------

const DOUBLE_WORDS: ReadonlySet<string> = new Set(['mock', 'fake', 'stub']);
const doubleWordOf = (name: string): string | null =>
  name.split(/[^A-Za-z0-9]+/).flatMap((part) => part.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|[0-9]+/g) ?? []).find((word) => DOUBLE_WORDS.has(word.toLowerCase())) ?? null;

const noTestDoubleInSource: Mold = {
  id: 'no-test-double-in-source',
  code: 'BE_SOURCE_FORM',
  judge: (file) => {
    const { ts } = file;
    if (isSpecPath(file.rel) || file.hfs.slotOf(file.rel)?.startsWith('be.tests.')) return null;
    const report = (id: Identifier): void => {
      const word = doubleWordOf(id.text);
      if (word) file.report(id, `\`${id.text}\` carries the test-double word \`${word}\` in production source. A double belongs in a spec or \`src/tests\`; a production offline or deterministic driver is an options-driven adapter of the port (its behaviour chosen by the module's options), renamed for what it does (\`TemplateCatalogAdapter\`, \`OfflineDrafter\`), and selected by configuration, never by being a mock.`);
    };
    return {
      node: (node) => {
        if ((ts.isClassDeclaration(node) || ts.isClassExpression(node) || ts.isFunctionDeclaration(node)) && node.name) report(node.name);
        else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && ts.isVariableStatement(node.parent.parent)
          && node.parent.parent.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) report(node.name);
      },
    };
  },
};

export const OWNER_MOLDS: readonly Mold[] = [infraImportOwner, serviceIsolation, noRepositoryClass, noTestDoubleInSource];
