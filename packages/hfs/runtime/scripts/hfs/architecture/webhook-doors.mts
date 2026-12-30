import path from 'node:path';
import type { ClassDeclaration, ClassExpression, Decorator, Declaration, Expression, MethodDeclaration, Node, SourceFile } from 'typescript';
import { canonical } from './config.mjs';
import type { ArchitectureConfig } from './config.mjs';
import { relativePath } from './typescript.mjs';
import type { TypeContext } from './type-context.mjs';
import type { ArchitectureViolation, CheckInput } from './hfs-graph.mjs';
import { allMoldSources, classesOf, isOwnedOrigin, isSpecPath, moldSources, originsOfType, packageMoldSources, resolved, type MoldSource } from './mold-sources.mjs';
import { sourceLocation } from '../../lib/ts-ast.mjs';

/**
 * The mold of a webhook (`be-webhook-shape` BE_WEBHOOK_SHAPE, `be-webhook-scope` BE_WEBHOOK_SCOPE). A `<provider>.webhook.ts` declares one
 * `@Controller` class with one `@Post`, at most one `@Get`, each a signed public route, and injects only the signature
 * service and domain services. Signed metadata and public webhook, callback or events routes stand nowhere else. What a
 * door or an intake does in its body is lint's.
 */
export const WEBHOOK_SHAPE_RULE_IDS = ['BE_WEBHOOK_SHAPE'];
export const WEBHOOK_SCOPE_RULE_IDS = ['BE_WEBHOOK_SCOPE'];

const SLOT = 'be.feature.webhooks.http';
const HTTP_VERBS: ReadonlySet<string> = new Set(['Get', 'Post', 'Put', 'Patch', 'Delete', 'All', 'Options', 'Head']);
type Class = ClassDeclaration | ClassExpression;

/** The source and exported name an expression is imported as: a named import, or a member of a namespace import. */
type Imported = (node: Expression) => { source: string; name: string } | null;

function importsOf(context: TypeContext, sourceFile: SourceFile): Imported {
  const { ts } = context;
  const named = new Map<string, { source: string; name: string }>();
  const namespaces = new Map<string, string>();
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const source = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    if (clause?.name) named.set(clause.name.text, { source, name: 'default' });
    const bindings = clause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) namespaces.set(bindings.name.text, source);
    if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) named.set(element.name.text, { source, name: (element.propertyName ?? element.name).text });
  }
  return (node) => {
    if (ts.isIdentifier(node)) return named.get(node.text) ?? null;
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
      const source = namespaces.get(node.expression.text);
      return source === undefined ? null : { source, name: node.name.text };
    }
    return null;
  };
}

interface File { config: ArchitectureConfig; context: TypeContext; source: MoldSource; imported: Imported }

const calleeOf = (file: File, decorator: Decorator): Expression => (file.context.ts.isCallExpression(decorator.expression) ? decorator.expression.expression : decorator.expression);
const argumentsOf = (file: File, decorator: Decorator): readonly Expression[] => (file.context.ts.isCallExpression(decorator.expression) ? decorator.expression.arguments : []);
const decoratorsOf = (file: File, node: Node): readonly Decorator[] => (file.context.ts.canHaveDecorators(node) ? file.context.ts.getDecorators(node) ?? [] : []);

/** The name a decorator has in `@nestjs/common`, or null. */
function nestName(file: File, decorator: Decorator): string | null {
  const found = file.imported(calleeOf(file, decorator));
  return found?.source === '@nestjs/common' ? found.name : null;
}

const verbsOf = (file: File, method: Node): string[] => decoratorsOf(file, method).map((decorator) => nestName(file, decorator)).filter((name): name is string => name !== null && HTTP_VERBS.has(name));
const isController = (file: File, node: Node): boolean => decoratorsOf(file, node).some((decorator) => nestName(file, decorator) === 'Controller');
/** A static method is no handler: Nest routes the instance's methods. */
const isStatic = (file: File, method: MethodDeclaration): boolean => Boolean(method.modifiers?.some((modifier) => modifier.kind === file.context.ts.SyntaxKind.StaticKeyword));
const routesOf = (file: File, controller: Class): MethodDeclaration[] => controller.members.filter((member): member is MethodDeclaration => file.context.ts.isMethodDeclaration(member) && !isStatic(file, member) && verbsOf(file, member).length > 0);

/** Whether a declaration's file belongs to the app's domain identity owner. */
function inIdentity(file: File, declaration: Declaration): boolean {
  const rel = relativePath(file.config.root, canonical(declaration.getSourceFile().fileName));
  return !rel.startsWith('..') && file.config.hfs.tierOf(rel) === 'domain' && file.config.hfs.ownerOf(rel)?.root.split('/').pop() === 'identity';
}

const symbolOf = (file: File, node: Node) => resolved(file.context, file.source.checker, file.source.checker.getSymbolAtLocation(node));

function unwrap(file: File, node: Node | undefined): Node | undefined {
  const { ts } = file.context;
  while (node && (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node))) node = node.expression;
  return node;
}

/** A property of a statically readable object, through aliases and spreads; the last write wins. */
function propertyValue(file: File, expression: Node | undefined, name: string, seen = new Set<Node>()): Node | undefined {
  const { ts } = file.context;
  const node = unwrap(file, expression);
  if (!node || seen.has(node)) return undefined;
  seen.add(node);
  if (ts.isObjectLiteralExpression(node)) {
    for (const property of [...node.properties].reverse()) {
      if (ts.isSpreadAssignment(property)) {
        const value = propertyValue(file, property.expression, name, seen);
        if (value) return value;
      } else if (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) {
        const key = ts.isComputedPropertyName(property.name) ? unwrap(file, property.name.expression) : property.name;
        if (key && (ts.isIdentifier(key) || ts.isStringLiteralLike(key)) && key.text === name) return ts.isPropertyAssignment(property) ? property.initializer : property.name;
      }
    }
    return undefined;
  }
  for (const declaration of symbolOf(file, ts.isPropertyAccessExpression(node) ? node.name : node)?.getDeclarations() ?? []) {
    const value = propertyValue(file, (declaration as { initializer?: Node }).initializer, name, seen);
    if (value) return value;
  }
  return undefined;
}

/** The `PublicReason` member a `reason` value is, with the declaration that names it. */
function reasonMember(file: File, reason: Node | undefined): { member: string; declaration: Declaration } | null {
  const { ts } = file.context;
  const value = unwrap(file, reason);
  if (!value) return null;
  const symbol = file.source.checker.getTypeAtLocation(value).getSymbol();
  const declaration = symbol?.valueDeclaration ?? symbol?.getDeclarations()?.[0];
  if (!declaration || !ts.isEnumMember(declaration) || declaration.parent.name.text !== 'PublicReason') return null;
  return { member: declaration.name.getText().replace(/["']/g, ''), declaration };
}

/** The `reason` of a decorator's options, when it is the identity owner's `PublicReason.<member>`. */
function identityReason(file: File, decorator: Decorator, member: string): boolean {
  const [options] = argumentsOf(file, decorator);
  const found = options && reasonMember(file, propertyValue(file, options, 'reason'));
  return Boolean(found && found.member === member && inIdentity(file, found.declaration));
}

/** `@Public` of the domain identity owner, however it is imported. */
function isPublic(file: File, decorator: Decorator): boolean {
  const { ts } = file.context;
  const callee = calleeOf(file, decorator);
  const symbol = symbolOf(file, ts.isPropertyAccessExpression(callee) ? callee.name : callee);
  return symbol?.getName() === 'Public' && Boolean(symbol.getDeclarations()?.some((declaration) => inIdentity(file, declaration)));
}

const keyOf = (node: Node): string => `${canonical(node.getSourceFile().fileName)}:${node.pos}`;

/** The domain methods a webhook HTTP module names in its exported `webhookVerifiers`. */
function declaredVerifiers(config: ArchitectureConfig, context: TypeContext, sources: readonly MoldSource[]): Set<string> {
  const { ts } = context;
  const found = new Set<string>();
  for (const source of sources) {
    if (config.hfs.classifyPath(source.rel).slot !== SLOT || !source.rel.endsWith('.module.ts')) continue;
    const file: File = { config, context, source, imported: importsOf(context, source.sourceFile) };
    for (const statement of source.sourceFile.statements) {
      if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)
        || !statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) continue;
      for (const entry of statement.declarationList.declarations) {
        const array = unwrap(file, entry.initializer);
        if (!ts.isIdentifier(entry.name) || entry.name.text !== 'webhookVerifiers' || !array || !ts.isArrayLiteralExpression(array)) continue;
        for (const element of array.elements) {
          const reference = unwrap(file, element);
          if (reference && ts.isPropertyAccessExpression(reference)) for (const declaration of symbolOf(file, reference.name)?.getDeclarations() ?? []) found.add(keyOf(declaration));
        }
      }
    }
  }
  return found;
}

/** The literal paths a route decorator gives: strings, lists, `{ path }`, constants, concatenations and templates. */
function routePaths(file: File, decorator: Decorator): string[] {
  const { ts } = file.context;
  const seen = new Set<Node>();
  const read = (original: Node | undefined): string[] => {
    const node = unwrap(file, original);
    if (!node || seen.has(node)) return [];
    seen.add(node);
    if (ts.isStringLiteralLike(node)) return [node.text];
    if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap(read);
    if (ts.isObjectLiteralExpression(node)) return read(propertyValue(file, node, 'path'));
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) return read(node.left).flatMap((left) => read(node.right).map((right) => left + right));
    if (ts.isTemplateExpression(node)) return node.templateSpans.reduce<string[]>((values, span) => values.flatMap((value) => read(span.expression).map((part) => value + part + span.literal.text)), [node.head.text]);
    const symbol = symbolOf(file, ts.isPropertyAccessExpression(node) ? node.name : node);
    return symbol?.getDeclarations()?.flatMap((declaration) => read((declaration as { initializer?: Node }).initializer)) ?? [];
  };
  return argumentsOf(file, decorator).flatMap(read);
}

/** Every webhook source a finding may stand in: not a spec, not the test tree. */
function judged(config: ArchitectureConfig, context: TypeContext): MoldSource[] {
  return [...moldSources(config, context), ...packageMoldSources(config, context)].filter((source) => !isSpecPath(source.rel) && !config.hfs.classifyPath(source.rel).slot?.startsWith('be.tests.'));
}

const isDoorFile = (config: ArchitectureConfig, rel: string): boolean => config.hfs.classifyPath(rel).slot === SLOT && rel.endsWith('.webhook.ts');

type Result = { violations: ArchitectureViolation[]; coverage: { status: string; files: number } };

export function checkWebhookScope({ config, context: checked }: CheckInput): Result {
  const context = checked as TypeContext;
  const { ts } = context;
  const violations: ArchitectureViolation[] = [];
  const sources = judged(config, context);
  let verifiers: Set<string> | null = null;
  const message = 'SignedWebhook metadata is allowed only on a `<provider>.webhook.ts` door in the webhook HTTP slot or an exact domain method declared in its HTTP module\'s exported `webhookVerifiers`. Move public webhook, callback and events routes into that door so signature verification and inbox handoff are enforced. A third-party OAuth redirect is exempt only as a GET with @Public({ reason: PublicReason.AuthHandshake }) on a path that is not a webhook or events route.';
  for (const source of sources) {
    // `Public` may arrive under any name through a re-export, so the text of a file excuses nothing.
    if (isDoorFile(config, source.rel)) continue;
    const file: File = { config, context, source, imported: importsOf(context, source.sourceFile) };
    const report = (node: Node): void => { violations.push({ ruleId: 'BE_WEBHOOK_SCOPE', path: source.rel, ...sourceLocation(source.sourceFile, node), message }); };
    const domainService = config.hfs.tierOf(source.rel) === 'domain' && source.rel.endsWith('.service.ts');
    const visit = (node: Node): void => {
      for (const decorator of decoratorsOf(file, node)) {
        if (!isPublic(file, decorator) || !identityReason(file, decorator, 'SignedWebhook')) continue;
        if (domainService && ts.isMethodDeclaration(node) && (verifiers ??= declaredVerifiers(config, context, allMoldSources(config, context).filter((other) => !isSpecPath(other.rel)))).has(keyOf(node))) continue;
        report(decorator);
      }
      ts.forEachChild(node, visit);
    };
    visit(source.sourceFile);
    for (const controller of classesOf(context, source)) {
      if (!ts.isClassDeclaration(controller) || !isController(file, controller)) continue;
      const classPublic = decoratorsOf(file, controller).filter((decorator) => isPublic(file, decorator));
      const prefix = decoratorsOf(file, controller).filter((decorator) => nestName(file, decorator) === 'Controller').flatMap((decorator) => routePaths(file, decorator));
      for (const method of routesOf(file, controller)) {
        const metadata = [...classPublic, ...decoratorsOf(file, method).filter((decorator) => isPublic(file, decorator))];
        if (metadata.length === 0 || metadata.some((decorator) => identityReason(file, decorator, 'SignedWebhook'))) continue;
        const paths = [...prefix, ...decoratorsOf(file, method).filter((decorator) => HTTP_VERBS.has(nestName(file, decorator) ?? '')).flatMap((decorator) => routePaths(file, decorator))];
        const redirect = verbsOf(file, method).every((verb) => verb === 'Get') && metadata.some((decorator) => identityReason(file, decorator, 'AuthHandshake'))
          && !paths.some((route) => /webhook|events/i.test(route));
        if (!redirect && paths.some((route) => /webhook|callback|events/i.test(route))) report(method.name);
      }
    }
  }
  return { violations, coverage: { status: 'checked', files: sources.length } };
}

/** Whether a decorator injects: `Inject` of Nest, a `@nestjs/typeorm` injector, or a function of a `*.decorators.ts` file. */
function isInjector(file: File, decorator: Decorator): boolean {
  const callee = calleeOf(file, decorator);
  if (!file.context.ts.isIdentifier(callee)) return false;
  const found = file.imported(callee);
  if ((found?.source === '@nestjs/common' && found.name === 'Inject') || found?.source === '@nestjs/typeorm') return true;
  return (symbolOf(file, callee)?.getDeclarations() ?? []).some((declaration) => declaration.getSourceFile().fileName.replaceAll('\\', '/').endsWith('.decorators.ts'));
}

/** What a door may be given: the signature service of `platform/http-security`, or a service of a domain owner. */
function isAllowedInjection(file: File, type: Node | undefined): boolean {
  if (!type) return false;
  const origins = originsOfType(file.context, file.source.checker, file.source.checker.getTypeAtLocation(type));
  return isOwnedOrigin(file.config, origins, 'WebhookSignatureService', 'http-security') || origins.some((origin) => {
    const rel = relativePath(file.config.root, canonical(origin.file));
    return origin.module === null && !rel.startsWith('..') && file.config.hfs.tierOf(rel) === 'domain' && path.posix.basename(rel).endsWith('.service.ts');
  });
}

/** Whether a route carries `@Public({ reason: PublicReason.SignedWebhook })` through an imported decorator. */
function isSigned(file: File, method: MethodDeclaration): boolean {
  const { ts } = file.context;
  return decoratorsOf(file, method).some((decorator) => {
    const callee = calleeOf(file, decorator);
    const [options] = argumentsOf(file, decorator);
    if (!ts.isIdentifier(callee) || !file.imported(callee) || !options || !ts.isObjectLiteralExpression(options)) return false;
    const reason = options.properties.find((property) => ts.isPropertyAssignment(property) && ts.isIdentifier(property.name) && property.name.text === 'reason');
    return Boolean(reason && ts.isPropertyAssignment(reason) && reasonMember(file, reason.initializer)?.member === 'SignedWebhook');
  });
}

export function checkWebhookShape({ config, context: checked }: CheckInput): Result {
  const context = checked as TypeContext;
  const { ts } = context;
  const violations: ArchitectureViolation[] = [];
  const sources = moldSources(config, context).filter((source) => isDoorFile(config, source.rel));
  for (const source of sources) {
    const file: File = { config, context, source, imported: importsOf(context, source.sourceFile) };
    const report = (node: Node | null, message: string): void => { violations.push({ ruleId: 'BE_WEBHOOK_SHAPE', path: source.rel, ...(node ? sourceLocation(source.sourceFile, node) : { line: 1, column: 1 }), message }); };
    const doors = classesOf(context, source).filter((node): node is ClassDeclaration => ts.isClassDeclaration(node) && isController(file, node));
    const [door] = doors;
    if (doors.length !== 1 || !door) {
      report(null, 'A webhook file declares one `@Controller` class: the provider door. Its own exported literal `PROVIDER_ACK` may accompany it in `<provider>.webhook.ts`.');
      continue;
    }
    const constructor = door.members.find((member) => ts.isConstructorDeclaration(member));
    const injected: { node: Node; type: Node | undefined }[] = [
      ...(constructor && ts.isConstructorDeclaration(constructor) ? constructor.parameters.map((parameter) => ({ node: parameter, type: parameter.type })) : []),
      ...door.members.filter((member) => ts.isPropertyDeclaration(member) && decoratorsOf(file, member).some((decorator) => isInjector(file, decorator))).map((member) => ({ node: member, type: (member as { type?: Node }).type })),
    ];
    for (const { node, type } of injected) {
      if (!isAllowedInjection(file, type)) report(node, `\`${node.getText(source.sourceFile)}\` is injected into a webhook door. A webhook injects only the \`WebhookSignatureService\` of \`platform/http-security\` and services of \`modules/domain\`; a bus, a repository, an \`EntityManager\` or a queue never reaches it.`);
    }
    const routes = routesOf(file, door);
    const verbs = routes.flatMap((route) => verbsOf(file, route));
    const count = (verb: string) => verbs.filter((entry) => entry === verb).length;
    if (verbs.length !== routes.length || count('Post') !== 1 || count('Get') > 1 || count('Post') + count('Get') !== verbs.length) {
      const listed = routes.length > 0 ? ` (${routes.map((route) => verbsOf(file, route).join('+')).join(', ')})` : '';
      report(door.name ?? door, `A webhook door has exactly one \`@Post\` delivery handler and at most one \`@Get\` subscription challenge (this class has ${routes.length} route methods${listed}).`);
      continue;
    }
    for (const route of routes.filter((entry) => !isSigned(file, entry))) {
      const name = ts.isIdentifier(route.name) ? route.name.text : 'the handler';
      report(route.name, `\`${name}\` is not \`@Public({ reason: PublicReason.SignedWebhook })\`. The signature is the authentication of a webhook: it is public by that declaration and no other.`);
    }
  }
  return { violations, coverage: { status: 'checked', files: sources.length } };
}
