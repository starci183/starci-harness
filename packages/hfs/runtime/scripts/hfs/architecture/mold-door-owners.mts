// The molds of who owns a declaration or a table: where an error family and a zod schema are declared and what their files hold, who may
// write the job row and a projection's tables, and what a consumer, an event and a projection file declare.
import path from 'node:path';
import type { CallExpression, ClassDeclaration, ClassExpression, InterfaceDeclaration, Node, SourceFile, Statement, Type, TypeAliasDeclaration, TypeElement, TypeNode } from 'typescript';
import type { ArchitectureViolation, CheckInput } from './hfs-graph.mjs';
import type { ArchitectureConfig } from './config.mjs';
import type { TypeContext } from './type-context.mjs';
import { inTestWorld, isPlatformOwner, originsOfType, type MoldSource, type Origin } from './mold-sources.mjs';
import { doorSources, moduleRef, originsOfNode, placeOf, reporter, walkFile, type Place, bare } from './mold-door.mjs';

export const DOOR_OWNERS_RULE_IDS = ['BE_ERROR_HOME', 'BE_SCHEMA_PLACE', 'BE_JOB_WRITE_OUTSIDE_OWNER', 'BE_PROJECTION_WRITE_OWNER', 'BE_PROJECTION_SHAPE', 'BE_EVENT_CONSUMER_SHAPE', 'BE_EVENT_BUS_SHAPE'];

const WRITE_METHODS = ['update', 'save', 'insert', 'upsert', 'delete', 'remove', 'increment', 'decrement', 'softDelete', 'softRemove', 'recover', 'restore', 'clear'];
const PROJECTION_SLOT = 'be.projections';
const SCHEMA_TIERS = ['domain', 'platform', 'integrations'];
const ZOD = /^zod(?:\/|$)/;
const MIXED = ['class-validator', 'class-transformer', '@nestjs/graphql'];
const SCHEMA_FILE = /\.schema(?:\.spec)?\.ts$/;
const SIBLING_SCHEMA = /^\.{1,2}\/(?:.*\/)?[^/]+\.schema(?:\.[cm]?[jt]s)?$/;
const COMMON_DIR = '/node_modules/@starci/common/';

type Class = ClassDeclaration | ClassExpression;

interface Judge {
  config: ArchitectureConfig;
  context: TypeContext;
  source: MoldSource;
  place: Place;
  base: string;
  report: ReturnType<typeof reporter>;
}

const relOf = ({ config }: Judge, file: string): string => path.relative(config.root, file).replaceAll('\\', '/');
const lastSegment = (root: string | null): string | null => root?.split('/').at(-1) ?? null;
const isTestComposition = ({ config, place }: Judge): boolean => place.tier === 'e2e' || place.tier === 'fixtures' || inTestWorld(config, place.rel);

/** Whether the type is, or extends, a declaration that `test` accepts. */
function derives(judge: Judge, type: Type | undefined, test: (name: string, file: string) => boolean, depth = 0): boolean {
  if (!type || depth > 24) return false;
  const symbol = type.getSymbol();
  if (symbol?.declarations?.some((declaration) => test(symbol.name, declaration.getSourceFile().fileName.replaceAll('\\', '/')))) return true;
  const target = (type as { target?: Type }).target ?? type;
  return target.isClassOrInterface() && judge.source.checker.getBaseTypes(target).some((base) => derives(judge, base, test, depth + 1));
}

/** The capability of the `errors/<capability>.error.ts` home the file is, or null. */
function errorHome({ source, place }: Judge): string | null {
  if (!place.owner) return null;
  return /^errors\/([a-z][a-z0-9-]*)\.error\.ts$/.exec(source.rel.slice(place.owner.length + 1))?.[1] ?? null;
}

/** error-home: an error class derives from DomainError and sits in the errors file of its owner. */
function judgeErrorClass(judge: Judge, node: Class): void {
  const { context, source, place, base, report } = judge;
  const { ts } = context;
  if (!node.name || !node.heritageClauses?.some((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)) return;
  const type = source.checker.getTypeAtLocation(node.name);
  const name = node.name.text;
  if (derives(judge, type, (symbol, file) => symbol === 'DomainError' && file.includes(COMMON_DIR))) {
    if (place.tier === 'package' || (place.slot === 'be.tests.world' && /(?:^|\/)tests\/world\/test-world\.error\.ts$/.test(source.rel))) return;
    // A class a spec declares and does not export is a test double of the base, not an error family.
    const exported = (ts.getModifiers(node as ClassDeclaration) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
      || source.sourceFile.statements.some((statement) => ts.isExportDeclaration(statement) && !statement.moduleSpecifier && statement.exportClause !== undefined && ts.isNamedExports(statement.exportClause)
        && statement.exportClause.elements.some((element) => (element.propertyName ?? element.name).text === name));
    if (/\.spec\.[cm]?ts$/.test(base) && !exported) return;
    const owner = lastSegment(place.owner);
    if (errorHome(judge) !== owner || owner === null) report('BE_ERROR_HOME', 'error-home', node.name, `\`${name}\` is an error class outside \`errors/<capability>.error.ts\` of its owner (\`${owner ?? '<capability>'}\`).`);
  } else if (derives(judge, type, (symbol, file) => symbol === 'Error' && /\/typescript\/lib\/lib\.[^/]*\.d\.ts$/.test(file))) {
    report('BE_ERROR_HOME', 'error-home', node.name, `\`${name}\` extends the built-in \`Error\`. An error class of the app extends \`DomainError\`.`);
  }
}

/** error-family-shape: the one enum, table and empty class an errors file exports. */
function judgeErrorFamily(judge: Judge, sourceFile: SourceFile): void {
  const { context, source, report } = judge;
  const { ts } = context;
  const capability = errorHome(judge);
  if (capability === null) return;
  const words = capability.split('-');
  const pascal = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('');
  const upper = words.join('_').toUpperCase();
  const [codeName, kindsName, className] = [`${pascal}ErrorCode`, `${upper}_ERROR_KINDS`, `${pascal}Error`];
  const say = (node: Node | null, message: string): void => report('BE_ERROR_HOME', 'error-family-shape', node, message);
  const exported = (statement: Statement): boolean => ts.canHaveModifiers(statement) && (ts.getModifiers(statement) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
  // A default export is not the named export the family is made of.
  const byDefault = (statement: Statement): boolean => ts.canHaveModifiers(statement) && (ts.getModifiers(statement) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword);
  const declared = sourceFile.statements.filter((statement) => exported(statement) && !byDefault(statement));
  const fromCommon = (node: Node, name: string): boolean => {
    const type = ts.isTypeNode(node) ? source.checker.getTypeFromTypeNode(node) : source.checker.getTypeAtLocation(node);
    const symbols = [type.aliasSymbol, type.getSymbol()];
    return symbols.some((symbol) => symbol?.name === name && (symbol.getDeclarations() ?? []).some((declaration) => declaration.getSourceFile().fileName.replaceAll('\\', '/').includes(COMMON_DIR)));
  };
  const code = declared.find((statement) => ts.isEnumDeclaration(statement) && statement.name.text === codeName);
  if (!code || !ts.isEnumDeclaration(code)) say(null, `The errors file exports no \`enum ${codeName}\`.`);
  else {
    const value = new RegExp(`^${upper}_[A-Z0-9]+(?:_[A-Z0-9]+)*$`);
    for (const member of code.members) {
      const initial = bare(context, member.initializer);
      const text = initial && ts.isStringLiteral(initial) ? initial.text : null;
      if (text === null || !value.test(text) || /_(?:EXCEPTION|ERROR)$/.test(text)) say(member, `\`${member.name.getText(sourceFile)}\` must be a string \`${upper}_...\` that does not end in \`_ERROR\` or \`_EXCEPTION\`.`);
    }
  }
  const declarator = declared.flatMap((statement) => (ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : []))
    .find((entry) => ts.isIdentifier(entry.name) && entry.name.text === kindsName);
  if (!declarator) say(null, `The errors file exports no \`${kindsName}\` table.`);
  else {
    const type = declarator.type;
    const [key, value] = type && ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName) && type.typeName.text === 'Record' ? type.typeArguments ?? [] : [];
    const keyOk = key && ts.isTypeReferenceNode(key) && ts.isIdentifier(key.typeName) && key.typeName.text === codeName;
    if (!keyOk || type === undefined || (type as import('typescript').TypeReferenceNode).typeArguments?.length !== 2 || !value || !ts.isTypeReferenceNode(value) || !fromCommon(value, 'ErrorKind')) say(declarator.name, `\`${kindsName}\` is typed \`Record<${codeName}, ErrorKind>\`.`);
  }
  const family = declared.find((statement) => ts.isClassDeclaration(statement) && statement.name?.text === className);
  if (!family || !ts.isClassDeclaration(family)) say(null, `The errors file exports no class \`${className}\`.`);
  else {
    const parent = family.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0];
    const [argument] = parent?.typeArguments ?? [];
    const argumentOk = parent?.typeArguments?.length === 1 && argument && ts.isTypeReferenceNode(argument) && ts.isIdentifier(argument.typeName) && argument.typeName.text === codeName;
    if (!parent || !fromCommon(parent.expression, 'DomainError') || !argumentOk || family.members.length > 0) say(family.name ?? family, `\`${className}\` is an empty class extending \`DomainError<${codeName}>\`.`);
  }
  for (const statement of sourceFile.statements) {
    if (ts.isExportAssignment(statement) || ts.isExportDeclaration(statement) || byDefault(statement)) { say(statement, `An errors file exports only \`${codeName}\`, \`${kindsName}\` and \`${className}\`.`); continue; }
    if (!exported(statement)) continue;
    const names = ts.isVariableStatement(statement)
      ? statement.declarationList.declarations.map((entry) => (ts.isIdentifier(entry.name) ? entry.name.text : undefined)).filter((entry) => entry !== kindsName).slice(0, 1)
      : [(statement as { name?: Node }).name].map((entry) => (entry && ts.isIdentifier(entry) ? entry.text : ''));
    const name = names[0];
    if (name !== undefined && name !== codeName && name !== kindsName && name !== className) say(statement, `\`${name}\` is exported from an errors file, which exports only the code enum, the kinds table and the class.`);
  }
}

/** The reasons a schema file holds more than zod values and types. */
function schemaProblems({ context }: Judge, sourceFile: SourceFile): string[] {
  const { ts } = context;
  const imported = (specifier: RegExp): Set<string> => {
    const names = new Set<string>();
    for (const statement of sourceFile.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || !specifier.test(statement.moduleSpecifier.text)) continue;
      const clause = statement.importClause;
      if (clause?.name) names.add(clause.name.text);
      const bindings = clause?.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) names.add(bindings.name.text);
      if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) names.add(element.name.text);
    }
    return names;
  };
  const zod = imported(ZOD);
  if (zod.size === 0) return ['it imports no zod, so it is not a boundary schema'];
  const declared = imported(SIBLING_SCHEMA);
  const rootOf = (expression: Node): string | null => {
    let current: Node = expression;
    for (;;) {
      if (ts.isIdentifier(current)) return current.text;
      if (ts.isCallExpression(current) || ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current)
        || ts.isNonNullExpression(current) || ts.isParenthesizedExpression(current) || ts.isAsExpression(current)) current = current.expression;
      else return null;
    }
  };
  const literal = (node: Node): boolean => ts.isNumericLiteral(node) || ts.isStringLiteralLike(node) || node.kind === ts.SyntaxKind.TrueKeyword
    || node.kind === ts.SyntaxKind.FalseKeyword || (ts.isPrefixUnaryExpression(node) && ts.isNumericLiteral(node.operand));
  const problem = (statement: Statement): string | null => {
    if (ts.isImportDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isExportDeclaration(statement)) return null;
    if (!ts.isVariableStatement(statement)) return `a ${ts.SyntaxKind[statement.kind]} is logic, not a schema value`;
    for (const declaration of statement.declarationList.declarations) {
      const init = bare(context, declaration.initializer);
      if (init && literal(init) && ts.isIdentifier(declaration.name)) { declared.add(declaration.name.text); continue; }
      const root = init ? rootOf(init) : null;
      if (!ts.isIdentifier(declaration.name) || root === null || !(zod.has(root) || declared.has(root))) return `${declaration.name.getText(sourceFile)} is not a zod schema (a schema file declares only zod chains and types)`;
      declared.add(declaration.name.text);
    }
    return null;
  };
  return sourceFile.statements.flatMap((statement) => problem(statement) ?? []);
}

/** schema-place: where zod may be named, and what may share that file. */
function judgeSchemaImport(judge: Judge, node: Node): void {
  const { config, source, place, base, report } = judge;
  const ref = moduleRef(judge.context, node);
  if (!ref) return;
  const inDoor = (place.slot?.startsWith('be.transport.') ?? false) || ['be.feature.webhooks.http', 'be.feature.realtime.graphql', 'be.feature.realtime.websocket', 'be.feature.realtime.sse'].includes(place.slot ?? '')
    || source.rel.split('/').slice(0, -1).includes('dto');
  const isSchema = SCHEMA_FILE.test(base);
  const say = (message: string): void => report('BE_SCHEMA_PLACE', 'schema-place', ref.specifier, message);
  if (isSchema && !inDoor && judge.context.ts.isImportDeclaration(node) && MIXED.includes(ref.value)) say(`This schema file also imports \`${ref.value}\`. A schema file holds zod only.`);
  if (!ZOD.test(ref.value)) return;
  const nivoos = place.slot !== null && (config.hfs.slot(place.slot) as { lintProfile?: string } | null)?.lintProfile === 'nivoos';
  if (inDoor) say('`zod` is imported in a transport door or a `dto/` folder. A door\'s input is validated by `class-validator`.');
  else if (place.tier === 'feature') say('`zod` is imported in a feature file. Schemas belong to the owners of boundary data.');
  else if (place.tier === 'package' || nivoos) return;
  else if (!isSchema) say('`zod` is imported outside a schema file. Declare the schema in `<name>.schema.ts` beside its reader.');
  else if (!SCHEMA_TIERS.includes(place.tier ?? '')) say(`\`zod\` is imported in a ${place.tier ?? 'non-owner'} file. Schemas belong to the owners of boundary data.`);
}

/** The classes (module null) a database write call targets, by the types of its receiver and arguments. */
function writtenOrigins({ context, source }: Judge, node: CallExpression): Origin[] {
  const { ts } = context;
  const callee = bare(context, node.expression);
  if (!ts.isPropertyAccessExpression(callee) || !WRITE_METHODS.includes(callee.name.text)) return [];
  const database = originsOfNode(context, source.checker, callee.expression).some((origin) => origin.module === 'typeorm'
    && (['EntityManager', 'DataSource', 'QueryRunner'].includes(origin.name) || origin.name.endsWith('QueryBuilder')));
  if (!database) return [];
  const candidates: Node[] = [...node.arguments];
  for (let link: Node | null = bare(context, callee.expression); link;) {
    if (ts.isCallExpression(link)) {
      candidates.push(...link.arguments);
      const inner: Node = bare(context, link.expression);
      link = ts.isPropertyAccessExpression(inner) ? bare(context, inner.expression) : null;
    } else link = ts.isPropertyAccessExpression(link) || ts.isElementAccessExpression(link) || ts.isNonNullExpression(link) || ts.isAwaitExpression(link) ? bare(context, link.expression as Node) : null;
  }
  // The entity of a builder write may come later in the same chain (`.delete().from(Entity)`).
  const wrapped = (inner: Node): Node => { let current = inner; while (current.parent && ts.isParenthesizedExpression(current.parent)) current = current.parent; return current; };
  for (let outer: CallExpression | null = node; outer;) {
    const member: Node = wrapped(outer).parent;
    const call: Node | undefined = member && wrapped(member).parent;
    if (!member || !ts.isPropertyAccessExpression(member) || bare(context, member.expression as Node) !== outer || !call || !ts.isCallExpression(call) || bare(context, call.expression as Node) !== member) break;
    outer = call;
    candidates.push(...call.arguments);
  }
  return candidates.flatMap((candidate) => originsOfType(context, source.checker, source.checker.getTypeAtLocation(candidate))).filter((origin) => origin.module === null);
}

/** job-write-owner and projection-write-owner: whose rows a write call changes. */
function judgeWrite(judge: Judge, node: CallExpression): void {
  const { config, source, place, base, report } = judge;
  // The write is asked first: a path is classified once a call is a database write, not on every call of the side.
  const origins = writtenOrigins(judge, node);
  if (!origins.length || isTestComposition(judge)) return;
  const targets = origins.map((origin) => placeOf(config, relOf(judge, origin.file)));
  const call = node.expression.getText(source.sourceFile);
  if (!(place.tier === 'platform' && lastSegment(place.owner) === 'jobs') && targets.some((target) => target.tier === 'platform' && lastSegment(target.owner) === 'jobs' && target.slot === 'be.persistence')) {
    report('BE_JOB_WRITE_OUTSIDE_OWNER', 'job-write-owner', node, `\`${call}\` writes the job row outside \`platform/jobs\`.`);
  }
  const entities = targets.filter((target) => target.slot === PROJECTION_SLOT && target.rel.endsWith('.projection-entity.ts'));
  const mine = place.slot === PROJECTION_SLOT && base.endsWith('.projection.ts');
  if (entities.length && !(mine && entities.every((target) => target.owner === place.owner))) report('BE_PROJECTION_WRITE_OWNER', 'projection-write-owner', node, `\`${call}\` writes a read-model table outside its own projection.`);
}

/** projection-shape, the declaration half: the public vocabulary of a projection class and what its index exports. */
function judgeProjection(judge: Judge, node: Node): void {
  const { context, place, base, report } = judge;
  const { ts } = context;
  if (place.slot !== PROJECTION_SLOT) return;
  if (base.endsWith('.projection.ts') && ts.isMethodDeclaration(node) && ts.isClassLike(node.parent) && ts.isIdentifier(node.name)) {
    if (ts.getCombinedModifierFlags(node) & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) return;
    const name = node.name.text;
    const match = /^[a-z]+/.exec(name);
    const verb = match && (match[0].length === name.length || /[A-Z]/.test(name.charAt(match[0].length))) ? match[0] : null;
    if (verb !== 'recompute' && verb !== 'get') report('BE_PROJECTION_SHAPE', 'projection-shape', node.name, `\`${name}\` is a public method of a projection, which has only \`recompute*\` and \`get*\`.`);
  }
  if (base === 'index.ts' && ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text.endsWith('.projection-entity')) {
    report('BE_PROJECTION_SHAPE', 'projection-shape', node, `\`${node.moduleSpecifier.text}\` is exported by a projection's index. The entity stays inside.`);
  }
}

/** event-consumer-shape, the placement and name half. */
function judgeConsumer(judge: Judge, node: Class): void {
  const { config, context, source, place, base, report } = judge;
  const { ts } = context;
  if (isTestComposition(judge) || (place.tier === 'platform' && ['event-bus', 'queue'].includes(lastSegment(place.owner) ?? ''))) return;
  const inTransport = place.slot === 'be.transport.message';
  const isConsumerFile = base.endsWith('.consumer.ts');
  const name = node.name?.text ?? 'this class';
  const at = node.name ?? node;
  const say = (target: Node, message: string): void => report('BE_EVENT_CONSUMER_SHAPE', 'event-consumer-shape', target, message);
  const implementsConsumer = (node.heritageClauses ?? []).some((clause) => clause.token === ts.SyntaxKind.ImplementsKeyword
    && clause.types.some((entry) => originsOfNode(context, source.checker, entry).some((origin) => origin.name === 'EventConsumer' && origin.module === null && isPlatformOwner(config, relOf(judge, origin.file), 'event-bus'))));
  if (!implementsConsumer) {
    if (inTransport && isConsumerFile) say(at, `This \`.consumer.ts\` file declares \`${name}\`, which does not implement \`EventConsumer\` of \`platform/event-bus\`.`);
    return;
  }
  if (!inTransport || !isConsumerFile) { say(at, `\`${name}\` implements \`EventConsumer\` outside \`transport/message/<event>.consumer.ts\`.`); return; }
  const property = node.members.find((member) => ts.isPropertyDeclaration(member) && ts.isIdentifier(member.name) && member.name.text === 'event');
  const value = property && ts.isPropertyDeclaration(property) ? bare(context, property.initializer) : undefined;
  const eventName = value ? source.checker.getTypeAtLocation(value).getProperty('eventName') : undefined;
  const type = value && eventName ? source.checker.getTypeOfSymbolAtLocation(eventName, value) : undefined;
  if (!type?.isStringLiteral()) { say(property ?? at, `\`${name}.event\` must be an event class whose static \`eventName\` is a string literal.`); return; }
  const stem = type.value.replaceAll(/[._]/gu, '-');
  const actual = base.slice(0, -'.consumer.ts'.length);
  if (stem !== actual) say(at, `The consumer of \`${type.value}\` is \`${stem}.consumer.ts\`, but this file is \`${actual}.consumer.ts\`.`);
}

/** event-dedupe-key: the payload type of an event declares the key, followed through the types of its own file. */
function judgeEvent(judge: Judge, node: Class): void {
  const { context, source, report } = judge;
  const { ts } = context;
  const parent = node.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]?.expression;
  const base = parent && bare(context, parent);
  if (!base || !ts.isIdentifier(base) || base.text !== 'BaseEvent') return;
  const local = new Map<string, InterfaceDeclaration | TypeAliasDeclaration>();
  for (const statement of source.sourceFile.statements) if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) local.set(statement.name.text, statement);
  const declaresKey = (members: readonly TypeElement[]): boolean => members.some((member) => ts.isPropertySignature(member) && ts.isIdentifier(member.name) && member.name.text === 'dedupeKey');
  const seen = new Set<string>();
  const carries = (name: string): boolean => {
    if (name === 'EventPayload') return true;
    const declaration = local.get(name);
    if (!declaration || seen.has(name)) return false;
    seen.add(name);
    if (ts.isTypeAliasDeclaration(declaration)) return carriesType(declaration.type);
    return declaresKey(declaration.members) || (declaration.heritageClauses ?? []).some((clause) => clause.types.some((entry) => {
      const named: Node = bare(context, entry.expression);
      return ts.isIdentifier(named) && carries(named.text);
    }));
  };
  const carriesType = (type: TypeNode): boolean => {
    if (ts.isTypeLiteralNode(type)) return declaresKey(type.members);
    if (ts.isIntersectionTypeNode(type)) return type.types.some(carriesType);
    return ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName) && carries(type.typeName.text);
  };
  const payload = node.members.find((member) => ts.isPropertyDeclaration(member) && ts.isIdentifier(member.name) && member.name.text === 'payload') as { type?: TypeNode } | undefined
    ?? node.members.filter(ts.isConstructorDeclaration).flatMap((member) => [...member.parameters]).find((parameter) => ts.isIdentifier(parameter.name) && parameter.name.text === 'payload' && (ts.getModifiers(parameter)?.length ?? 0) > 0);
  if (!payload?.type || !carriesType(payload.type)) report('BE_EVENT_BUS_SHAPE', 'event-dedupe-key', node.name ?? node, `The payload of \`${node.name?.text ?? 'the event'}\` has no \`dedupeKey\`.`);
}

export function checkDoorOwners({ config, context: checked }: CheckInput): { violations: ArchitectureViolation[]; coverage: { status: string; files: number } } {
  const context = checked as TypeContext;
  const { ts } = context;
  const violations: ArchitectureViolation[] = [];
  const sources = doorSources(config, context);
  for (const source of sources) {
    const judge: Judge = { config, context, source, place: placeOf(config, source.rel), base: path.posix.basename(source.rel), report: reporter(violations, source) };
    const { text } = source.sourceFile;
    const isEvent = /(?:^|\/)src\/modules\/events\/.+\.event\.ts$/.test(source.rel);
    const errors = text.includes('extends');
    judgeErrorFamily(judge, source.sourceFile);
    if (judge.base.endsWith('.schema.ts')) {
      for (const problem of schemaProblems(judge, source.sourceFile)) judge.report('BE_SCHEMA_PLACE', 'schema-file-values-only', null, `This schema file holds logic: ${problem}.`);
    }
    walkFile(context, source.sourceFile, (node) => {
      judgeSchemaImport(judge, node);
      judgeProjection(judge, node);
      if (ts.isCallExpression(node)) judgeWrite(judge, node);
      if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
        if (errors) judgeErrorClass(judge, node);
        judgeConsumer(judge, node);
        if (isEvent) judgeEvent(judge, node);
      }
    });
  }
  return { violations, coverage: { status: 'checked', files: sources.length } };
}
