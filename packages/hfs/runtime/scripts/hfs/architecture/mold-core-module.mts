import type { ClassDeclaration, Expression, MethodDeclaration, Node } from 'typescript';
import { isSpecPath } from './mold-sources.mjs';
import { isName, decoratorCall, wrapped, bare, declarationsAt, decoratorName, hasDecorator, importsFrom, isDeclarationPath, keyText, relOfDeclaration, type Mold, type MoldFile } from './mold-core.mjs';

/**
 * `be-module-shape` `BE_MODULE_SHAPE`, the mold of a Nest module and of its definition. Globality is decided by the app root, a module
 * imports only modules of its own owner, its definition is one typed builder of its kind, its one factory is `static register`
 * and a file holds one module.
 */
const CODE = 'BE_MODULE_SHAPE';

/** The tiers whose capabilities have a representative module. */
const CAPABILITY_TIERS: ReadonlySet<string | null> = new Set(['domain', 'platform', 'integrations', 'projections']);
/** The tiers whose `<x>.module.ts` files are modules of the product. */
const MODULE_TIERS: ReadonlySet<string | null> = new Set(['feature', 'domain', 'platform', 'integrations', 'projections', 'queues', 'events']);
const OTHER_FACTORIES: ReadonlySet<string> = new Set(['registerAsync', 'forRoot', 'forRootAsync', 'forFeature', 'forFeatureAsync']);
const NEST_KIT = '@starci/nest-kit';

const inTestWorld = (file: MoldFile): boolean => {
  const slot = file.hfs.slotOf(file.rel);
  return slot === 'be.tests.world' || Boolean(slot?.startsWith('be.tests.world.'));
};

const isModuleDeclaration = (file: MoldFile, node: Node): boolean => file.ts.isClassDeclaration(node) && hasDecorator(file.ts, node, 'Module');

const hasModifier = (file: MoldFile, node: Node, kind: number): boolean =>
  file.ts.canHaveModifiers(node) && (file.ts.getModifiers(node)?.some((modifier) => modifier.kind === kind) ?? false);
/** An abstract member declares no implementation: it is no factory of the module. */
const isAbstract = (file: MoldFile, node: Node): boolean => hasModifier(file, node, file.ts.SyntaxKind.AbstractKeyword);

const noGlobalDecorator: Mold = {
  id: 'no-global-decorator',
  code: CODE,
  judge: (file) => {
    if (isDeclarationPath(file.rel)) return null;
    const { ts } = file;
    const aliases = importsFrom(ts, file.sourceFile, () => true);
    return {
      node: (node) => {
        if (!ts.isDecorator(node)) return;
        const expression = decoratorCall(ts, node).callee;
        const name = ts.isIdentifier(expression) ? expression.text : null;
        const namespaced = ts.isPropertyAccessExpression(expression) && expression.name.text === 'Global' && aliases.get(identifierText(file, expression.expression)) === '*';
        if (name === 'Global' || (name !== null && aliases.get(name) === 'Global') || namespaced) {
          file.report(node, '`@Global()` makes a module global from inside itself. Globality is a composition decision: the app registers the capability once with `X.register({ isGlobal: true, ...options })` in `app.module.ts`.');
        }
      },
    };
  },
};

/** The name an expression is, when it is written as one identifier, else the empty text. */
const identifierText = (file: MoldFile, node: Node): string => {
  const value = bare(file.ts, node);
  return file.ts.isIdentifier(value) ? value.text : '';
};

const globalMessage = (key: string): string =>
  `\`${key}: true\` outside \`apps/<app>/src/app.module.ts\` and its \`compose/<area>.ts\` groups makes a module global from the wrong place. Only the app registers a capability, once, with \`isGlobal: true\`; here keep the module's own default.`;

const isGlobalOnlyInApp: Mold = {
  id: 'is-global-only-in-app',
  code: CODE,
  judge: (file) => {
    const { ts } = file;
    const role = file.hfs.appRole(file.rel)?.entry;
    if (isDeclarationPath(file.rel) || role === 'app.module.ts' || role === 'compose/<area>.ts' || inTestWorld(file)) return null;
    const isTrue = (node: Node): boolean => bare(ts, node).kind === ts.SyntaxKind.TrueKeyword;
    const assigns = (kind: number): boolean => kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment;
    return {
      node: (node) => {
        if (ts.isPropertyAssignment(node) && isTrue(node.initializer)) {
          if (ts.isComputedPropertyName(node.name) && !ts.isStringLiteral(bare(ts, node.name.expression))) return;
          const key = keyText(ts, node.name);
          if (key === 'isGlobal') file.report(node, globalMessage(key));
          // a dynamic module literal `{ module: X, global: true }` is the same global registration
          else if (key === 'global' && ts.isObjectLiteralExpression(node.parent) && node.parent.properties.some((item) => (ts.isPropertyAssignment(item) || ts.isShorthandPropertyAssignment(item)) && keyText(ts, item.name) === 'module')) file.report(node, globalMessage(key));
        }
        if (!ts.isBinaryExpression(node) || !assigns(node.operatorToken.kind) || !isTrue(node.right)) return;
        const left = bare(ts, node.left);
        if (ts.isPropertyAccessExpression(left) && left.name.text === 'isGlobal') {
          file.report(node, globalMessage('isGlobal'));
        }
      },
    };
  },
};

const noCrossOwnerModuleImport: Mold = {
  id: 'no-cross-owner-module-import',
  code: CODE,
  judge: (file) => {
    const { ts } = file;
    if (isDeclarationPath(file.rel) || (file.hfs.slotOf(file.rel) ?? '').startsWith('be.app.')) return null;
    const here = file.hfs.ownerOf(file.rel);
    const declaringOwner = (identifier: Node): string | null => {
      const declaration = declarationsAt(file, identifier)[0];
      return declaration ? file.hfs.ownerOf(relOfDeclaration(file, declaration)) : null;
    };
    return {
      node: (node) => {
        if (!ts.isDecorator(node) || decoratorName(ts, node) !== 'Module') return;
        const written = decoratorCall(ts, node).call?.arguments[0];
        const metadata = written && bare(ts, written);
        if (!metadata || !ts.isObjectLiteralExpression(metadata)) return;
        const imports = metadata.properties.find((item) => ts.isPropertyAssignment(item) && !ts.isComputedPropertyName(item.name) && keyText(ts, item.name) === 'imports');
        const list = imports && ts.isPropertyAssignment(imports) ? bare(ts, imports.initializer) : null;
        if (!list || !ts.isArrayLiteralExpression(list)) return;
        for (const element of list.elements) {
          const entry = bare(ts, element);
          const callee = ts.isCallExpression(entry) ? bare(ts, entry.expression) : null;
          const reference: Expression | null = ts.isIdentifier(entry) ? entry
            : callee && ts.isPropertyAccessExpression(callee) ? bare(ts, callee.expression) : null;
          if (!reference || !ts.isIdentifier(reference)) continue;
          // a package module is `be-infra-owner`'s concern; the same owner is one owner
          const there = declaringOwner(reference);
          if (there !== null && there !== here) {
            file.report(entry, `\`${reference.text}\` is a module of another owner. A capability's representative module is registered once in \`app.module.ts\` and consumed through its \`Inject*()\` decorators; only a transport module may import its own feature's application module, and a representative its own sub-modules.`);
          }
        }
      },
    };
  },
};

const typedModuleDefinition: Mold = {
  id: 'typed-module-definition',
  code: CODE,
  judge: (file) => {
    const { ts } = file;
    if (isDeclarationPath(file.rel)) return null;
    return {
      node: (node) => {
        if (!ts.isNewExpression(node) || !isName(ts, node.expression, 'ConfigurableModuleBuilder')) return;
        if (!node.typeArguments?.length) file.report(node, '`ConfigurableModuleBuilder` has no options type. Write `new ConfigurableModuleBuilder<CapabilityOptions>()` so `register` is checked.');
      },
    };
  },
};

const staticModuleRegister: Mold = {
  id: 'static-module-register',
  code: CODE,
  judge: (file) => {
    const { ts } = file;
    if (isDeclarationPath(file.rel)) return null;
    return {
      node: (node) => {
        if (!ts.isClassDeclaration(node) || !isModuleDeclaration(file, node)) return;
        for (const member of node.members) {
          const callable = ts.isMethodDeclaration(member) || ts.isAccessor(member);
          if ((!callable && !ts.isPropertyDeclaration(member)) || !member.name || !ts.isIdentifier(member.name) || isAbstract(file, member)) continue;
          const name = member.name.text;
          if (OTHER_FACTORIES.has(name)) file.report(member, `\`${name}\` is not a module factory of this codebase. The only factory is \`static register(options)\`: options are parsed once in \`main.ts\`, so there is no \`forRoot\`, \`forFeature\` or \`registerAsync\`.`);
          else if (callable && name === 'register' && !hasModifier(file, member, ts.SyntaxKind.StaticKeyword)) {
            file.report(member, '`register` builds a dynamic module and must be `static`; an instance method cannot be called from `imports`.');
          }
        }
      },
    };
  },
};

const oneModulePerFile: Mold = {
  id: 'one-module-per-file',
  code: CODE,
  judge: (file) => {
    if (isDeclarationPath(file.rel)) return null;
    let seen = 0;
    return {
      node: (node) => {
        if (!isModuleDeclaration(file, node)) return;
        seen += 1;
        // on the `class` word: the decorators and `export default` before it may stand on lines of their own
        if (seen > 1) file.report(node.getChildren(file.sourceFile).find((child) => child.kind === file.ts.SyntaxKind.ClassKeyword) ?? node, 'This file declares a second `@Module` class. One transport or application module has one file; split this one out.');
      },
    };
  },
};

/** The builder chain calls from the `new ConfigurableModuleBuilder<...>()` outward. */
function builderChain(file: MoldFile, start: Node): { name: string | null; args: readonly Expression[] }[] {
  const { ts } = file;
  const calls: { name: string | null; args: readonly Expression[] }[] = [];
  let node: Node = start;
  for (;;) {
    const reached = wrapped(ts, node);
    const member = reached.parent;
    if (!member || !(ts.isPropertyAccessExpression(member) || ts.isElementAccessExpression(member)) || member.expression !== reached) break;
    const call = wrapped(ts, member).parent;
    if (!call || !ts.isCallExpression(call)) break;
    // `.setExtras` and `["setExtras"]` name the same member; a member named any other way is a call of the chain all the same
    const key = ts.isPropertyAccessExpression(member) ? member.name : bare(ts, member.argumentExpression);
    calls.push({ name: ts.isIdentifier(key) || ts.isStringLiteral(key) ? key.text : null, args: call.arguments });
    node = call;
  }
  return calls;
}

function chainFaults(file: MoldFile, calls: ReturnType<typeof builderChain>, representative: boolean): string[] {
  const { ts } = file;
  const missing: string[] = [];
  const extras = calls.find((entry) => entry.name === 'setExtras');
  const named = calls.find((entry) => entry.name === 'setClassMethodName');
  const isRegisterName = (node: Node | undefined): boolean => {
    const value = node && bare(ts, node);
    return Boolean(value && ts.isStringLiteral(value) && value.text === 'register');
  };
  if (representative) {
    const defaults = extras?.args[0] && bare(ts, extras.args[0]);
    const localByDefault = Boolean(defaults && ts.isObjectLiteralExpression(defaults)
      && defaults.properties.some((item) => ts.isPropertyAssignment(item) && keyText(ts, item.name) === 'isGlobal' && bare(ts, item.initializer).kind === ts.SyntaxKind.FalseKeyword));
    if (!localByDefault) missing.push('`.setExtras({ isGlobal: false }, ...)` is missing or does not default `isGlobal` to a literal `false`');
    if (named && !isRegisterName(named.args[0])) missing.push('`.setClassMethodName(...)` names a factory other than "register"');
  } else {
    if (extras) missing.push('a sub-module, feature or transport module is never global, so it has no `.setExtras(...)`');
    if (!named || !isRegisterName(named.args[0])) missing.push('`.setClassMethodName("register")` is missing');
  }
  if (calls.at(-1)?.name !== 'build') missing.push('the chain does not end in `.build()`');
  return missing;
}

function helperFaults(imported: string | undefined, wanted: string, hasTypeArguments: boolean): string[] {
  if (imported !== 'defineConfigurableModule' && imported !== 'defineCapabilityModule') return [`\`${imported ?? 'this call'}\` is not a module definition helper`];
  const missing: string[] = [];
  if (imported !== wanted) missing.push(wanted === 'defineCapabilityModule' ? 'the representative module of a capability defines itself with `defineCapabilityModule`, which adds the `isGlobal` extra defaulting to false' : 'a sub-module, feature, transport or cli group is never global, so it defines itself with `defineConfigurableModule`');
  if (!hasTypeArguments) missing.push('the call does not state its options type (`<XOptions>`)');
  return missing;
}

/** `{ kind, name, representative }` of a `<x>.module.ts` or `<x>.module-definition.ts` of a product tier, else null. */
function moduleFileOf(file: MoldFile): { kind: 'module' | 'definition'; name: string; representative: boolean } | null {
  const suffix = file.base.endsWith('.module-definition.ts') ? '.module-definition.ts' : file.base.endsWith('.module.ts') ? '.module.ts' : null;
  if (!suffix) return null;
  const tier = file.hfs.tierOf(file.rel);
  if (!MODULE_TIERS.has(tier)) return null;
  const name = file.base.slice(0, file.base.length - suffix.length);
  const root = file.hfs.ownerOf(file.rel);
  const ownerName = root?.split('/').at(-1);
  const representative = CAPABILITY_TIERS.has(tier) && root !== null && file.rel.slice(root.length + 1) === `${ownerName}${suffix}`;
  return { kind: suffix === '.module.ts' ? 'module' : 'definition', name, representative };
}

/** `static register(options: typeof OPTIONS_TYPE): DynamicModule`, the one allowed override. */
function isRegisterOverride(file: MoldFile, member: MethodDeclaration): boolean {
  const { ts } = file;
  if (!hasModifier(file, member, ts.SyntaxKind.StaticKeyword)) return false;
  const [parameter] = member.parameters;
  // `options`, written plainly: no pattern, no default, no rest
  if (!parameter || !ts.isIdentifier(parameter.name) || parameter.initializer || parameter.dotDotDotToken || parameter.modifiers) return false;
  const annotation = parameter.type && bare(ts, parameter.type);
  const returns = member.type && bare(ts, member.type);
  return member.parameters.length === 1
    && Boolean(annotation && ts.isTypeQueryNode(annotation) && ts.isIdentifier(annotation.exprName) && annotation.exprName.text === 'OPTIONS_TYPE')
    && Boolean(returns && ts.isTypeReferenceNode(returns) && ts.isIdentifier(returns.typeName) && returns.typeName.text === 'DynamicModule');
}

const HELPER_SHAPE = '`defineCapabilityModule<XOptions>()` of `@starci/nest-kit` (or `new ConfigurableModuleBuilder<XOptions>().setExtras({ isGlobal: false }, (d, e) => ({ ...d, global: e.isGlobal })).build()`)';
const PLAIN_SHAPE = '`defineConfigurableModule<XOptions>()` of `@starci/nest-kit` (or `new ConfigurableModuleBuilder<XOptions>().setClassMethodName("register").build()`)';

const capabilityModuleShape: Mold = {
  id: 'capability-module-shape',
  code: CODE,
  judge: (file) => {
    const { ts } = file;
    if (isDeclarationPath(file.rel) || isSpecPath(file.rel)) return null;
    const scope = moduleFileOf(file);
    if (!scope) return null;
    if (scope.kind === 'definition') {
      const helper = scope.representative ? 'defineCapabilityModule' : 'defineConfigurableModule';
      const shape = scope.representative ? HELPER_SHAPE : PLAIN_SHAPE;
      const chain = (node: Node | null, missing: string): void => file.report(node, `The module definition of this kind must be ${shape}: ${missing}.`);
      const kit = importsFrom(ts, file.sourceFile, (source) => source === NEST_KIT);
      let found = false;
      return {
        node: (node) => {
          const helped = ts.isCallExpression(node) ? identifierText(file, node.expression) : '';
          if (ts.isCallExpression(node) && kit.has(helped)) {
            found = true;
            const missing = helperFaults(kit.get(helped), helper, Boolean(node.typeArguments?.length));
            if (missing.length > 0) chain(node, missing.join('; '));
            return;
          }
          if (!ts.isNewExpression(node) || !isName(ts, node.expression, 'ConfigurableModuleBuilder')) return;
          found = true;
          const missing = chainFaults(file, builderChain(file, node), scope.representative);
          if (missing.length > 0) chain(node, missing.join('; '));
        },
        end: () => { if (!found) chain(null, `no \`${helper}<XOptions>()\` is called here`); },
      };
    }
    return {
      node: (node) => {
        if (!ts.isClassDeclaration(node) || !isModuleDeclaration(file, node)) return;
        for (const member of (node as ClassDeclaration).members) {
          if (!(ts.isMethodDeclaration(member) || ts.isAccessor(member)) || !ts.isIdentifier(member.name) || member.name.text !== 'register' || isAbstract(file, member)) continue;
          if (!scope.representative) file.report(member, `\`${node.name?.text ?? 'This class'}\` is a sub-module, feature module, transport module or cli group: it declares its providers in \`@Module({...})\` and has no \`register\` of its own. Only the representative module of a capability may override \`register\`.`);
          else if (!ts.isMethodDeclaration(member) || !isRegisterOverride(file, member)) file.report(member, `The only \`register\` a capability module may declare is the override \`static register(options: typeof OPTIONS_TYPE): DynamicModule\`, with \`OPTIONS_TYPE\` from \`./${scope.name}.module-definition\`.`);
        }
      },
    };
  },
};

export const MODULE_MOLDS: readonly Mold[] = [
  noGlobalDecorator, isGlobalOnlyInApp, noCrossOwnerModuleImport, capabilityModuleShape, typedModuleDefinition, staticModuleRegister, oneModulePerFile,
];
