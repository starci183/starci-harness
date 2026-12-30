import type {
  CallExpression, ClassDeclaration, ClassExpression, Decorator, Expression, Node, ObjectLiteralExpression,
  PropertyDeclaration, Symbol as TsSymbol, Type, TypeNode,
} from 'typescript';
import { decoratorCall, bare, mayName, decoratorName, decoratorsOf, keyText, originsAt, originsOfTsType, relOfDeclaration, resolvedOf, textOfLiteral, isAssignmentPattern, type Mold, type MoldFile } from './mold-core.mjs';
import { relativePath } from './typescript.mjs';
import { canonical } from './config.mjs';
import { hasAnyFlag } from '../../lib/ts-ast.mjs';

/**
 * The molds of the persistence door: who may hold an `EntityManager` or a connection (`be-unnamed-data-access`, `be-transport-shape`), the one injector per database
 * (`be-connection-duplicate`), what an entity declares (`be-entity-extends-base` and contexts/code/be/persistence/entity.yaml).
 */
const INFRA_TYPES: ReadonlySet<string> = new Set(['EntityManager', 'DataSource', 'QueryRunner']);
const CONNECTION_TYPES: ReadonlySet<string> = new Set(['DataSource', 'QueryRunner']);
const INJECTOR = 'InjectEntityManagerOf';
const PERSISTENCE_CAPABILITIES: ReadonlySet<string> = new Set(['database', 'inbox', 'event-bus', 'queue', 'jobs', 'effects', 'saga', 'outbox', 'realtime', 'http-security']);

// -- where a file sits -----------------------------------------------------------------------------

export const relOfOrigin = (file: MoldFile, origin: string): string => relativePath(file.config.root, canonical(origin));
export const inPlatform = (file: MoldFile, rel: string, capability: string): boolean => {
  const found = file.hfs.classify(rel);
  return found.slot === 'be.platform' && found.bindings?.['capability'] === capability;
};
export const inDatabaseCapability = (file: MoldFile, rel: string): boolean => inPlatform(file, rel, 'database');
export const inCli = (file: MoldFile, rel: string): boolean => file.hfs.slotOf(rel) === 'be.app.cli' || file.hfs.slotOf(rel) === 'be.cli';
export const inTestWorld = (file: MoldFile, rel: string): boolean => {
  const slot = file.hfs.slotOf(rel);
  return slot === 'be.tests.world' || Boolean(slot?.startsWith('be.tests.world.'));
};
export const ownerNameOf = (file: MoldFile, rel: string): string | null => {
  const bindings = file.hfs.classify(rel).bindings ?? {};
  return bindings['capability'] ?? bindings['feature'] ?? file.hfs.ownerOf(rel)?.split('/').pop() ?? null;
};
export function mayHoldEntityManager(file: MoldFile, rel: string): boolean {
  const slot = file.hfs.slotOf(rel);
  const base = rel.slice(rel.lastIndexOf('/') + 1);
  if (slot === 'be.feature.application') return base.endsWith('.handler.ts');
  if (slot === 'be.domain') return base.endsWith('.service.ts');
  if (slot === 'be.projections') return base.endsWith('.projection.ts');
  if (slot === 'be.queues') return base.endsWith('.queue.ts');
  return Boolean(slot?.startsWith('be.platform')) && PERSISTENCE_CAPABILITIES.has(ownerNameOf(file, rel) ?? '');
}

// -- the reads the persistence molds share -----------------------------------------------------------

export const infraTypeOf = (file: MoldFile, node: Node): string | null =>
  originsAt(file, node).find((entry) => entry.module === 'typeorm' && INFRA_TYPES.has(entry.name))?.name ?? null;

export const isPackageType = (file: MoldFile, node: Node, name: string, pkg: string): boolean =>
  originsAt(file, node).some((origin) => origin.name === name && origin.module === pkg);

export interface InjectionSite {
  node: Node;
  kind: 'param' | 'property';
  calls: { name: string; args: readonly Expression[] }[];
  annotation: TypeNode | null;
}

const decoratorCalls = (file: MoldFile, node: Node): InjectionSite['calls'] => {
  const { ts } = file;
  return decoratorsOf(ts, node).flatMap((decorator) => {
    const { call, callee } = decoratorCall(ts, decorator);
    return call && ts.isIdentifier(callee) ? [{ name: callee.text, args: call.arguments }] : [];
  });
};

/** Every constructor parameter and class property: the places a provider is injected. */
export function injectionSites(file: MoldFile, handle: (site: InjectionSite) => void): (node: Node) => void {
  const { ts } = file;
  return (node) => {
    if (ts.isConstructorDeclaration(node)) {
      for (const parameter of node.parameters) {
        handle({ node: parameter.name, kind: 'param', calls: decoratorCalls(file, parameter), annotation: parameter.type ?? null });
      }
    } else if (ts.isPropertyDeclaration(node) && !node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AbstractKeyword)) {
      handle({ node, kind: 'property', calls: decoratorCalls(file, node), annotation: node.type ?? null });
    }
  };
}

// -- `be-unnamed-data-access`: the injector and the doors ------------------------------------------------------------------

const mustInjectEntityManager: Mold = {
  id: 'must-inject-entity-manager',
  code: 'BE_UNNAMED_DATA_ACCESS',
  judge: (file) => {
    const declared = new Set(file.hfs.connections.map((connection) => connection.name));
    const listed = [...declared].map((name) => `\`${name}\``).join(', ') || 'none: declare the database in hfs.json';
    return {
      node: injectionSites(file, ({ node, kind, calls, annotation }) => {
        if (kind !== 'param' || !annotation || infraTypeOf(file, annotation) !== 'EntityManager') return;
        const named = calls.some((call) => {
          const first = call.args[0] && bare(file.ts, call.args[0]);
          return call.name === INJECTOR && call.args.length === 1 && first !== undefined && file.ts.isStringLiteral(first) && declared.has(first.text);
        });
        if (!named) file.report(node, `\`EntityManager\` is injected without \`InjectEntityManagerOf("<name>")\`. The type alone does not say WHICH database this is; only the injector with the name of a declared database (${listed}) as a string literal names one, and a lookalike, a bare \`InjectEntityManager()\` or a name that is not declared names none. Inject it with \`InjectEntityManagerOf\` and the database this class reads.`);
      }),
    };
  },
};

/** What each class hands out, read once: the members of a class are inferred, and many constructors receive the same one. */
const handedOut = new WeakMap<Type, { member: string; type: string; wrapper: string } | null>();

/** The public member of a first-party class that hands out a connection, else null. */
function exposedConnection(file: MoldFile, annotation: TypeNode): { member: string; type: string; wrapper: string } | null {
  const { ts, checker } = file;
  const type = checker.getTypeFromTypeNode(annotation);
  const symbol = type.getSymbol();
  const declaration = symbol && hasAnyFlag(symbol.flags, ts.SymbolFlags.Class) ? symbol.declarations?.[0] : null;
  if (!symbol || !declaration || declaration.getSourceFile().fileName.replaceAll('\\', '/').includes('/node_modules/')) return null;
  const known = handedOut.get(type);
  if (known !== undefined) return known;
  for (const property of checker.getPropertiesOfType(type)) {
    if (property.declarations?.some((entry) => hasAnyFlag(ts.getCombinedModifierFlags(entry), ts.ModifierFlags.Private | ts.ModifierFlags.Protected))) continue;
    const memberType = checker.getTypeOfSymbolAtLocation(property, annotation);
    for (const candidate of [memberType, ...memberType.getCallSignatures().map((signature) => signature.getReturnType())]) {
      const found = connectionOfType(file, candidate);
      if (found) {
        const exposed = { member: property.getName(), type: found, wrapper: symbol.getName() };
        handedOut.set(type, exposed);
        return exposed;
      }
    }
  }
  handedOut.set(type, null);
  return null;
}

function connectionOfType(file: MoldFile, type: Type | null | undefined): string | null {
  if (!type) return null;
  const awaited = file.checker.getAwaitedType(type) ?? type;
  return originsOfTsType(file, awaited).find((entry) => entry.module === 'typeorm' && CONNECTION_TYPES.has(entry.name))?.name ?? null;
}

/** The written annotation of a class property or a constructor parameter that `node` stands inside, else null. */
function siteAnnotationOf(file: MoldFile, node: Node): TypeNode | null {
  const { ts } = file;
  for (let current: Node = node; current.parent; current = current.parent) {
    const owner = current.parent;
    const annotated = (ts.isPropertyDeclaration(owner) || ts.isParameter(owner) || ts.isVariableDeclaration(owner) || ts.isPropertySignature(owner)
      || ts.isFunctionLike(owner) || ts.isIndexSignatureDeclaration(owner) || ts.isTypePredicateNode(owner)) && (owner as { type?: Node }).type === current;
    if (!annotated) continue;
    const isParam = ts.isParameter(owner) && ts.isIdentifier(owner.name) && ts.isConstructorDeclaration(owner.parent);
    return ts.isPropertyDeclaration(owner) || isParam ? current as TypeNode : null;
  }
  return null;
}

/** The connection a `{ provide, useValue | useFactory }` literal binds a token to. */
function providedConnection(file: MoldFile, literal: ObjectLiteralExpression): string | null {
  const { ts, checker } = file;
  for (const sibling of literal.properties) {
    if (!ts.isPropertyAssignment(sibling) && !ts.isShorthandPropertyAssignment(sibling) && !ts.isMethodDeclaration(sibling) && !ts.isAccessor(sibling)) continue;
    if (!ts.isIdentifier(sibling.name)) continue;
    const key = sibling.name.text;
    if (key !== 'useValue' && key !== 'useFactory') continue;
    const value: Node = ts.isPropertyAssignment(sibling) ? sibling.initializer : ts.isShorthandPropertyAssignment(sibling) ? sibling.name : sibling;
    const type = checker.getTypeAtLocation(value);
    const found = connectionOfType(file, key === 'useValue' ? type : type.getCallSignatures()[0]?.getReturnType());
    if (found) return found;
  }
  return null;
}

/** The half of `named-entity-manager-only` that is mold: who declares, receives, names or provides a connection. */
const namedEntityManagerOnly: Mold = {
  id: 'named-entity-manager-only',
  code: 'BE_UNNAMED_DATA_ACCESS',
  judge: (file) => {
    const { ts } = file;
    const mayHold = inDatabaseCapability(file, file.rel) || inCli(file, file.rel) || inTestWorld(file, file.rel);
    const sites = injectionSites(file, ({ node, kind, annotation }) => {
      if (!annotation) return;
      const type = infraTypeOf(file, annotation);
      if (!type) {
        const wrapper = kind === 'param' && !mayHold ? exposedConnection(file, annotation) : null;
        if (wrapper) file.report(node, `\`${wrapper.wrapper}\` exposes a \`${wrapper.type}\` through \`${wrapper.member}\`, and this class receives it. A connection wrapper is not a service dependency: inject the shared EntityManager with its named injector and call it directly.`);
        return;
      }
      if (kind === 'property') file.report(node, `\`${type}\` is injected as a class property. Property injection hides the dependency from the constructor and the app module. Receive the named-injector \`EntityManager\` as a constructor parameter.`);
      else if (type !== 'EntityManager' && !mayHold) file.report(node, `\`${type}\` is injected here. A \`DataSource\` or \`QueryRunner\` is built and held only by the platform database capability, the cli app and the test world in \`src/tests/world\`; specs take \`world.db.<connection>\`; everything else injects the shared \`EntityManager\` through its named injector and calls it directly.`);
    });
    return {
      node: (node) => {
        sites(node);
        if (mayHold) return;
        if (ts.isTypeReferenceNode(node)) {
          const found = originsAt(file, node).find((entry) => entry.module === 'typeorm' && INFRA_TYPES.has(entry.name))?.name;
          if (!found || !CONNECTION_TYPES.has(found)) return;
          const site = siteAnnotationOf(file, node);
          if (site && infraTypeOf(file, site)) return;
          file.report(node, `\`${found}\` is written here outside the platform database capability, the cli app and the test world. A wrapper service that returns, holds or hands out a connection is the same door as injecting it: the connection is opened and held only by \`platform/database\`, and everything else calls the shared EntityManager through its named injector.`);
        } else if ((ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node) || ts.isMethodDeclaration(node) || ts.isAccessor(node))
          && !ts.isComputedPropertyName(node.name) && keyText(ts, node.name) === 'provide' && ts.isObjectLiteralExpression(node.parent) && !isAssignmentPattern(ts, node.parent)) {
          const found = providedConnection(file, node.parent);
          if (found) file.report(node, `This provider is bound to a \`${found}\`. A token that resolves to a connection object is a second door to the database: only \`platform/database\`, the cli app and the test world provide one.`);
        }
      },
    };
  },
};

// -- `be-unnamed-data-access`: repositories and tables ---------------------------------------------------------------------

const calledName = (file: MoldFile, decorator: Decorator): string | null => {
  const { ts } = file;
  const { call, callee } = decoratorCall(ts, decorator);
  return call && ts.isIdentifier(callee) ? callee.text : null;
};

const REPOSITORY_MESSAGE = 'Inject the shared EntityManager with the named injector and call it directly. A repository is bound to ONE entity, so it cannot carry a transaction into a second table - and a use case that grows a second write then has to be rewritten rather than extended.';

const noInjectedRepository: Mold = {
  id: 'no-injected-repository',
  code: 'BE_UNNAMED_DATA_ACCESS',
  judge: (file) => {
    const { ts } = file;
    const carries = (node: Node): boolean => {
      for (let owner: Node | undefined = node.parent; owner && !ts.isClassLike(owner); owner = owner.parent) {
        if (decoratorsOf(ts, owner).some((decorator) => calledName(file, decorator) === 'InjectRepository')) return true;
      }
      return false;
    };
    const isForFeature = (written: Node): boolean => {
      const callee = bare(ts, written);
      return ts.isPropertyAccessExpression(callee) && callee.name.text === 'forFeature' && isPackageType(file, callee.expression, 'TypeOrmModule', '@nestjs/typeorm');
    };
    return {
      node: (node) => {
        if (ts.isDecorator(node)) {
          if (calledName(file, node) === 'InjectRepository') file.report(node, REPOSITORY_MESSAGE);
        } else if (ts.isTypeReferenceNode(node)) {
          if (['Repository', 'TreeRepository', 'MongoRepository'].some((name) => isPackageType(file, node, name, 'typeorm')) && !carries(node)) file.report(node, REPOSITORY_MESSAGE);
        } else if (ts.isCallExpression(node) && isForFeature(node.expression)) {
          file.report(node, '`TypeOrmModule.forFeature(...)` registers repositories, and this back end has none. Register the entities once on the connection in the platform database capability and call the shared EntityManager.');
        }
      },
    };
  },
};

const requireEntityTableName: Mold = {
  id: 'require-entity-table-name',
  code: 'BE_UNNAMED_DATA_ACCESS',
  judge: (file) => {
    const { ts } = file;
    const isTableName = (node: Node): boolean => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node);
    const named = (written: Expression): boolean => {
      const argument = bare(ts, written);
      return isTableName(argument) || (ts.isObjectLiteralExpression(argument)
        && argument.properties.some((property) => ts.isPropertyAssignment(property) && !ts.isComputedPropertyName(property.name) && keyText(ts, property.name) === 'name' && isTableName(bare(ts, property.initializer))));
    };
    return {
      node: (node) => {
        if (!ts.isDecorator(node) || calledName(file, node) !== 'Entity') return;
        if (!decoratorCall(ts, node).call?.arguments.some(named)) {
          file.report(node, '`@Entity()` here lets the ORM infer the table name from the class name, so renaming the class renames the table - which `synchronize` performs as a DROP and CREATE rather than a migration. A class rename is a refactor; a dropped table is an outage. Name the table.');
        }
      },
    };
  },
};

// -- `be-entity-extends-base`: the shared columns --------------------------------------------------------------------------

const TIMESTAMPS: Readonly<Record<string, string>> = { created_at: 'createdAt', updated_at: 'updatedAt' };
const MANAGED: Readonly<Record<string, string>> = { CreateDateColumn: 'created_at', UpdateDateColumn: 'updated_at' };
const DATABASE_MODULE = '@modules/platform/database';

/** A written option of a decorator's options object and, when it is a literal, its value. */
function optionOf(file: MoldFile, written: Node | undefined, key: string): { present: boolean; value?: unknown } {
  const { ts } = file;
  const options = written && bare(ts, written);
  if (!options || !ts.isObjectLiteralExpression(options)) return { present: false };
  for (const property of options.properties) {
    if ((!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) || ts.isComputedPropertyName(property.name)) continue;
    const name = ts.isIdentifier(property.name) || ts.isStringLiteral(property.name) || ts.isNumericLiteral(property.name) ? property.name.text : undefined;
    if (name !== key) continue;
    const value = ts.isPropertyAssignment(property) ? bare(ts, property.initializer) : null;
    if (value && ts.isStringLiteral(value)) return { present: true, value: value.text };
    if (value && value.kind === ts.SyntaxKind.FalseKeyword) return { present: true, value: false };
    return { present: true };
  }
  return { present: false };
}

interface Column { name: string; call: CallExpression | null }

function columnDecorator(file: MoldFile, node: Node, names: ReadonlySet<string>): Column | undefined {
  const { ts } = file;
  for (const decorator of decoratorsOf(ts, node)) {
    const name = decoratorName(ts, decorator);
    if (name !== null && names.has(name)) return { name, call: decoratorCall(ts, decorator).call };
  }
  return undefined;
}

const optionsOf = (file: MoldFile, call: CallExpression | null): Node | undefined => call?.arguments.map((argument) => bare(file.ts, argument)).find((argument) => file.ts.isObjectLiteralExpression(argument));

/** The column a decorator maps: its literal `name`, else the column the property `createdAt` / `updatedAt` stands for. */
function columnOf(file: MoldFile, member: PropertyDeclaration, options: Node | undefined): unknown {
  const named = optionOf(file, options, 'name');
  if (named.present) return named.value;
  const property = keyText(file.ts, member.name);
  return Object.keys(TIMESTAMPS).find((column) => TIMESTAMPS[column] === property);
}

/** The shared timestamp column a property maps through a database-set decorator, or undefined. */
function timestampColumnOf(file: MoldFile, member: PropertyDeclaration): string | undefined {
  const managed = columnDecorator(file, member, new Set(Object.keys(MANAGED)));
  if (managed) {
    const column = columnOf(file, member, optionsOf(file, managed.call));
    return typeof column === 'string' && column === MANAGED[managed.name] ? column : undefined;
  }
  const plain = columnDecorator(file, member, new Set(['Column']));
  if (!plain) return undefined;
  const options = optionsOf(file, plain.call);
  const column = columnOf(file, member, options);
  if (typeof column !== 'string' || TIMESTAMPS[column] === undefined) return undefined;
  const databaseSet = optionOf(file, options, 'insert').value === false || optionOf(file, options, 'update').value === false || optionOf(file, options, 'default').present;
  return databaseSet ? column : undefined;
}

function isGeneratedUuid(file: MoldFile, member: PropertyDeclaration): boolean {
  const generated = columnDecorator(file, member, new Set(['PrimaryGeneratedColumn']));
  if (!generated) return false;
  const [first, second] = (generated.call?.arguments ?? []).map((argument) => bare(file.ts, argument));
  const strategy = first && file.ts.isStringLiteral(first) ? first.text : optionOf(file, first, 'type').value;
  const name = optionOf(file, second && file.ts.isObjectLiteralExpression(second) ? second : first, 'name');
  return strategy === 'uuid' && (!name.present || name.value === 'id');
}

const SHARED_BASES: ReadonlySet<string> = new Set(['AbstractEntity', 'UuidAbstractEntity']);

/**
 * A table that has only one of the two shared time columns, set by the database: the entity extends no shared base and maps that one
 * column, alone, with `@Column({ ..., insert: false, update: false })`.
 */
function mapsLoneDatabaseTimestamp(file: MoldFile, node: ClassDeclaration | ClassExpression, properties: readonly PropertyDeclaration[]): boolean {
  const { ts } = file;
  const inherits = node.heritageClauses?.some((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword
    && clause.types.some((type) => ts.isIdentifier(type.expression) && SHARED_BASES.has(type.expression.text))) ?? false;
  const mapped = properties.flatMap((member) => {
    const decorator = columnDecorator(file, member, new Set(['Column', ...Object.keys(MANAGED)]));
    if (!decorator) return [];
    const options = optionsOf(file, decorator.call);
    const column = columnOf(file, member, options);
    return typeof column === 'string' && TIMESTAMPS[column] !== undefined ? [{ name: decorator.name, options }] : [];
  });
  const [only] = mapped;
  return !inherits && mapped.length === 1 && only !== undefined && only.name === 'Column' && !optionOf(file, only.options, 'default').present
    && optionOf(file, only.options, 'insert').value === false && optionOf(file, only.options, 'update').value === false;
}

const entityExtendsBase: Mold = {
  id: 'entity-extends-base',
  code: 'BE_ENTITY_EXTENDS_BASE',
  judge: (file) => {
    const { ts } = file;
    if (/(?:^|\/)platform\/database\/abstract\.entity\.ts$/.test(file.rel)) return null;
    const judgeClass = (node: ClassDeclaration | ClassExpression): void => {
      if (!columnDecorator(file, node, new Set(['Entity']))) return;
      const entity = node.name?.text ?? 'the entity';
      const properties = node.members.filter((member): member is PropertyDeclaration => ts.isPropertyDeclaration(member));
      const timestamps = mapsLoneDatabaseTimestamp(file, node, properties) ? [] : properties.flatMap((member) => {
        const column = timestampColumnOf(file, member);
        return column === undefined ? [] : [{ member, column }];
      });
      const keys = new Set(timestamps.map((entry) => entry.column)).size === Object.keys(TIMESTAMPS).length ? properties.filter((member) => isGeneratedUuid(file, member)) : [];
      const base = keys.length > 0 ? 'UuidAbstractEntity' : 'AbstractEntity';
      for (const { member, column } of timestamps) file.report(member, `\`${entity}\` maps \`${column}\` itself. Columns every table shares are inherited, never repeated (contexts/code/be/persistence/base-entity.yaml): extend \`${base}\` imported from \`${DATABASE_MODULE}\` and drop this property. A table whose timestamps the application sets, or that lacks one of them, extends nothing and maps its own with a plain \`@Column\`; one that has only one of them, set by the database, maps it with \`@Column({ ..., insert: false, update: false })\`.`);
      for (const member of keys) file.report(member, `\`${entity}\` maps the generated uuid \`id\` beside \`created_at\` and \`updated_at\` itself. Columns every table shares are inherited, never repeated (contexts/code/be/persistence/base-entity.yaml): extend \`UuidAbstractEntity\` imported from \`${DATABASE_MODULE}\` and drop the three properties.`);
    };
    return { node: (node) => { if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) judgeClass(node); } };
  },
};

// -- `be-connection-duplicate` and `be-transport-shape`: one connection per database, and where an EntityManager is injected ------------------

const RAW_CONNECTION_CALLS: ReadonlySet<string> = new Set(['InjectEntityManager', 'InjectDataSource', 'getEntityManagerToken']);

function isTypedParameterDecorator(file: MoldFile, symbol: TsSymbol): boolean {
  const target = resolvedOf(file, symbol) as TsSymbol;
  const declaration = target.declarations?.find(file.ts.isTypeAliasDeclaration);
  return target.name === 'TypedParameterDecorator' && declaration !== undefined && inPlatform(file, relOfDeclaration(file, declaration), 'composition');
}

const isEntityManagerArgument = (file: MoldFile, type: Type): boolean => originsOfTsType(file, type).some((origin) => origin.module === 'typeorm' && origin.name === 'EntityManager');

function isEntityManagerDecoratorNode(file: MoldFile, written: Node, depth: number): boolean {
  const { ts, checker } = file;
  const node = bare(ts, written);
  if (!ts.isTypeReferenceNode(node) || depth > 4) return false;
  const symbol = checker.getSymbolAtLocation(node.typeName);
  if (!symbol) return false;
  if (isTypedParameterDecorator(file, symbol)) {
    const argument = node.typeArguments?.[0];
    return argument ? isEntityManagerArgument(file, checker.getTypeFromTypeNode(argument)) : false;
  }
  const declaration = resolvedOf(file, symbol)?.declarations?.find(ts.isTypeAliasDeclaration);
  return declaration ? isEntityManagerDecoratorNode(file, declaration.type, depth + 1) : false;
}

/** Whether a type is a parameter decorator that injects an `EntityManager`. */
function isEntityManagerDecorator(file: MoldFile, type: Type): boolean {
  const alias = type.aliasSymbol;
  if (!alias) return false;
  if (isTypedParameterDecorator(file, alias)) {
    const argument = type.aliasTypeArguments?.[0];
    return argument ? isEntityManagerArgument(file, argument) : false;
  }
  const declaration = alias.declarations?.find(file.ts.isTypeAliasDeclaration);
  return declaration ? isEntityManagerDecoratorNode(file, declaration.type, 1) : false;
}

const startsWithPrefix = (file: MoldFile, node: Node | undefined, prefixes: readonly string[]): boolean => {
  const { ts } = file;
  const text = textOfLiteral(ts, node);
  if (text !== null) return prefixes.some((prefix) => text.startsWith(`${prefix}_`));
  const value = node && bare(ts, node);
  if (!value || !ts.isTemplateExpression(value)) return false;
  const [span] = value.templateSpans;
  return value.head.text === '' && span !== undefined && ts.isIdentifier(bare(ts, span.expression)) && span.literal.text.startsWith('_');
};

function isEnvSourceReader(file: MoldFile, object: Node): boolean {
  const envSource = originsAt(file, object).some((origin) => origin.name === 'EnvSource' && inPlatform(file, relOfOrigin(file, origin.file), 'config'));
  return envSource && file.checker.getTypeAtLocation(object).getConstructSignatures().length === 0;
}

const oneConnectionPerDatabase: Mold = {
  id: 'one-connection-per-database',
  code: 'BE_CONNECTION_DUPLICATE',
  judge: (file) => {
    const { ts, rel } = file;
    const databaseFile = (role: string): boolean => inDatabaseCapability(file, rel) && file.base === `database.${role}.ts`;
    const decoratorsFile = databaseFile('decorators');
    const configFile = databaseFile('config');
    const mayRawInject = decoratorsFile || inCli(file, rel) || (file.hfs.slotOf(rel) === 'be.tests.fixtures' && file.base === 'database.ts');
    const mayBuild = inDatabaseCapability(file, rel) || inCli(file, rel);
    const prefixes = file.hfs.connections.map((connection) => connection.envPrefix);

    const checkInjector = (name: string, typeNode: Node, reportNode: Node): void => {
      const type = file.checker.getTypeAtLocation(typeNode);
      if (![type, ...type.getCallSignatures().map((signature) => signature.getReturnType())].some((candidate) => isEntityManagerDecorator(file, candidate))) return;
      if (decoratorsFile && name === INJECTOR) return;
      file.report(reportNode, `\`${name}\` is an EntityManager injector that is not \`InjectEntityManagerOf\` of \`platform/database/database.decorators.ts\`. A capability- or feature-specific injector, a second injector for one database and an alias are all a second door to the same database: use \`InjectEntityManagerOf("<database>")\` with a database declared in \`hfs.json\`.`);
    };
    const registration = (node: Node, what: string): void => file.report(node, `\`${what}\` builds a connection outside the platform database capability and the cli app. A connection is registered once, in \`platform/database\`; the cli app builds its \`DataSource\` from the same \`parseDatabaseConfig(env, name)\`.`);
    const judgeCall = (node: CallExpression): void => {
      const callee = bare(ts, node.expression);
      // the callee's type is asked only where its symbol does not already fix another name
      const raw = mayName(file, callee, (name) => RAW_CONNECTION_CALLS.has(name)) ? originsAt(file, callee) : [];
      if (raw.some((origin) => origin.module === '@nestjs/typeorm' && RAW_CONNECTION_CALLS.has(origin.name))) {
        const name = raw.find((origin) => RAW_CONNECTION_CALLS.has(origin.name))?.name;
        if (name && !mayRawInject) file.report(node, `\`${name}\` is called here. A database is reached only through \`InjectEntityManagerOf("<name>")\`: \`${name}\` is written in \`platform/database/database.decorators.ts\`, the cli app and the test database fixture, and nowhere else. Inject the shared EntityManager with \`InjectEntityManagerOf("<database>")\`.`);
        return;
      }
      if (ts.isPropertyAccessExpression(callee) && ['forRoot', 'forRootAsync'].includes(callee.name.text) && isPackageType(file, callee.expression, 'TypeOrmModule', '@nestjs/typeorm')) {
        if (!mayBuild) registration(node, `TypeOrmModule.${callee.name.text}`);
        return;
      }
      if (configFile && (ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)) && isEnvSourceReader(file, callee.expression)) {
        const [first] = node.arguments;
        if (!startsWithPrefix(file, first, prefixes)) {
          const key = textOfLiteral(ts, first) ?? '<not a declared prefix literal>';
          file.report(first ?? node, `\`${key}\` is read in \`database.config.ts\`, whose environment keys all start with the prefix of a declared database (\`${prefixes.join('`, `')}\`, each followed by \`_\`). A key of another prefix would point a database at another one. Read \`<PREFIX>_<NAME>\` only, as a string literal or as \`\${prefix}_<NAME>\` over the database's own prefix.`);
        }
      }
    };
    return {
      node: (node) => {
        if (ts.isCallExpression(node)) judgeCall(node);
        else if (ts.isNewExpression(node)) {
          if (isPackageType(file, node.expression, 'DataSource', 'typeorm') && !mayBuild && !inTestWorld(file, rel)) registration(node, 'new DataSource(...)');
        } else if (ts.isVariableDeclaration(node)) {
          const init = node.initializer && bare(ts, node.initializer);
          if (ts.isIdentifier(node.name) && init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init) || ts.isCallExpression(init))) checkInjector(node.name.text, node.name, node.name);
        } else if (ts.isFunctionDeclaration(node) && node.name) {
          checkInjector(node.name.text, node.name, node.name);
        } else if (ts.isExportSpecifier(node)) {
          const exported = node.name.text;
          const local = node.propertyName ?? node.name;
          // re-exporting the injector under its own name is the owner's public surface; an alias is a second injector
          if (exported === INJECTOR || (!node.parent.parent.moduleSpecifier && local.text === exported)) return;
          checkInjector(exported, local, node.name);
        }
      },
    };
  },
};

const emInjectionSlots: Mold = {
  id: 'em-injection-slots',
  code: 'BE_TRANSPORT_SHAPE',
  judge: (file) => {
    if (mayHoldEntityManager(file, file.rel)) return null;
    return {
      node: injectionSites(file, ({ node, annotation }) => {
        if (!annotation || infraTypeOf(file, annotation) !== 'EntityManager') return;
        file.report(node, `\`EntityManager\` is injected in a file of slot \`${file.hfs.slotOf(file.rel) ?? 'no slot'}\`. Only an application \`*.handler.ts\`, a domain \`*.service.ts\`, a projection's \`*.projection.ts\` and the platform capabilities that own a \`persistence/\` (database, inbox, event-bus, queue, jobs, saga, outbox, realtime, http-security) reach the database. Transport dispatches a command or query, an integration calls its provider, an app composes: move the data access into a handler or a domain service.`);
      }),
    };
  },
};

export const DATA_MOLDS: readonly Mold[] = [
  mustInjectEntityManager, namedEntityManagerOnly, noInjectedRepository, requireEntityTableName, entityExtendsBase, oneConnectionPerDatabase, emInjectionSlots,
];
