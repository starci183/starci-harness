import fs from 'node:fs';
import path from 'node:path';
import type { ClassDeclaration, Declaration, Identifier, Node, SourceFile } from 'typescript';
import type { ArchitectureConfig } from './config.mjs';
import type { TypeContext } from './type-context.mjs';
import type { ArchitectureViolation, CheckInput } from './hfs-graph.mjs';
import { inTestWorld, isSpecPath, moldSources, packageMoldSources, resolved, type MoldSource } from './mold-sources.mjs';
import { sourceLocation } from '../../lib/ts-ast.mjs';

/**
 * `be-module-definition-missing` `module-definition-required` (BE_MODULE_DEFINITION_MISSING): every module of the product has its
 * `<x>.module-definition.ts` and `<x>.options.ts` beside its `<x>.module.ts`, extends the `ConfigurableModuleClass` of that
 * definition, and is listed in an `imports` array only as `X.register(...)`, never as a bare class. Specs and the test world
 * are composition roots and are not judged.
 */
export const MODULE_DEFINITION_RULE_IDS = ['BE_MODULE_DEFINITION_MISSING'];

const RULE = 'BE_MODULE_DEFINITION_MISSING';
/** The tiers whose `<x>.module.ts` files are modules of the product. */
const MODULE_TIERS: ReadonlySet<string | null> = new Set(['feature', 'domain', 'platform', 'integrations', 'projections', 'queues', 'events']);

/** The PascalCase options type a module name implies: `acme-pay-feed-http` gives `AcmePayFeedHttpOptions`. */
const optionsTypeOf = (name: string): string => `${name.replace(/(?:^|-)(\w)/g, (_: string, letter: string) => letter.toUpperCase())}Options`;

/** Whether a class carries the Nest `Module` decorator, written as `@Module` or `@Module(...)`. */
function isModuleClass(context: TypeContext, node: ClassDeclaration): boolean {
  const { ts } = context;
  return (ts.getDecorators(node) ?? []).some((decorator) => {
    const expression = ts.isCallExpression(decorator.expression) ? decorator.expression.expression : decorator.expression;
    return ts.isIdentifier(expression) && expression.text === 'Module';
  });
}

/** Whether `ConfigurableModuleClass` of `./<name>.module-definition` is the local name the class extends. */
function extendsDefinition(context: TypeContext, sourceFile: SourceFile, node: ClassDeclaration, name: string): boolean {
  const { ts } = context;
  const base = node.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]?.expression;
  if (!base || !ts.isIdentifier(base)) return false;
  return sourceFile.statements.some((statement) => {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) return false;
    if (statement.moduleSpecifier.text !== `./${name}.module-definition`) return false;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) return false;
    return bindings.elements.some((element) => element.name.text === base.text && (element.propertyName ?? element.name).text === 'ConfigurableModuleClass');
  });
}

/** Whether an identifier names a module class the app itself declares. */
function namesAppModule(context: TypeContext, source: MoldSource, identifier: Identifier): boolean {
  const symbol = resolved(context, source.checker, source.checker.getSymbolAtLocation(identifier));
  return (symbol?.declarations ?? []).some((declaration: Declaration) => !declaration.getSourceFile().fileName.includes('/node_modules/')
    && context.ts.isClassDeclaration(declaration) && isModuleClass(context, declaration));
}

function judgeFile(config: ArchitectureConfig, context: TypeContext, source: MoldSource, report: (node: Node | null, message: string) => void): void {
  const { ts } = context;
  const base = path.posix.basename(source.rel);
  const module = base.endsWith('.module.ts') && MODULE_TIERS.has(config.hfs.tierOf(source.rel));
  const name = base.slice(0, -'.module.ts'.length);
  if (module) {
    const folder = path.dirname(path.join(config.root, ...source.rel.split('/')));
    const type = optionsTypeOf(name);
    if (!fs.existsSync(path.join(folder, `${name}.module-definition.ts`))) report(null, `\`${name}.module.ts\` has no sibling \`${name}.module-definition.ts\`. Every module builds its base class: \`export const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN, OPTIONS_TYPE } = new ConfigurableModuleBuilder<${type}>().setClassMethodName("register").build()\`.`);
    if (!fs.existsSync(path.join(folder, `${name}.options.ts`))) report(null, `\`${name}.module.ts\` has no sibling \`${name}.options.ts\`. Declare \`export type ${type} = EmptyOptions\` there (\`import type { EmptyOptions } from @starci/common\`, with a one-line doc saying the module takes no options yet), or its real options.`);
  }
  const visit = (node: Node): void => {
    if (module && ts.isClassDeclaration(node) && isModuleClass(context, node) && !extendsDefinition(context, source.sourceFile, node, name)) {
      const label = node.name?.text ?? 'This class';
      report(node.name ?? node, `\`${label}\` must be \`@Module({...}) export class ${label} extends ConfigurableModuleClass {}\` with \`ConfigurableModuleClass\` imported from \`./${name}.module-definition\`.`);
    }
    if (ts.isPropertyAssignment(node) && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) && node.name.text === 'imports' && ts.isArrayLiteralExpression(node.initializer)) {
      for (const entry of node.initializer.elements) {
        if (ts.isIdentifier(entry) && namesAppModule(context, source, entry)) report(entry, `\`${entry.text}\` is imported as a bare class. Every module is registered through its definition: write \`${entry.text}.register({...})\` (\`{}\` when it takes no options).`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source.sourceFile);
}

export function checkModuleDefinition({ config, context: checked }: CheckInput): { violations: ArchitectureViolation[]; coverage: { status: string; files: number } } {
  const context = checked as TypeContext;
  const violations: ArchitectureViolation[] = [];
  let files = 0;
  for (const source of [...moldSources(config, context), ...packageMoldSources(config, context)]) {
    if (isSpecPath(source.rel) || inTestWorld(config, source.rel)) continue;
    files += 1;
    judgeFile(config, context, source, (node, message) => violations.push({ ruleId: RULE, path: source.rel,
      ...(node ? sourceLocation(source.sourceFile, node) : { line: 1, column: 1 }), message }));
  }
  return { violations, coverage: { status: 'checked', files } };
}
