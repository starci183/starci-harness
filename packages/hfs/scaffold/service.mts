// starci app add service | spec - the one way a `*.service.ts` and its unit spec come into being.
//
// Unit test standard: only `*.service.ts` files are unit-tested, each with exactly one colocated
// `<name>.service.spec.ts`, built with `Test.createTestingModule({ providers }).compile()` and `moduleRef.get(Service)`,
// with the providers equal to the constructor dependencies and every double taken from `@starci/jest-preset`. This module
// writes that spec: it reads the service constructor with the repository's own TypeScript compiler API and PRE-FILLS one
// provider per dependency, so the author starts from a spec that already compiles, provides exactly what the service asks
// for and has one placeholder `it` per public method.
//
// The token of an `Inject<Name>()` decorator is `<NAME>` (UPPER_SNAKE of the name), exported from the module the decorator is
// imported from (the capability decorators file, through its index) - the convention the `injection-token-exported` law keeps.
// The double of a token comes from `ruleParams.be.specDoubles` of the slot manifest, the same table the lint law
// `spec-infra-double-from-kit` holds a spec to, so the skeleton satisfies the law by construction.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type TypeScript from 'typescript';
import { explainPath } from '../runtime/scripts/hfs/check/check.mjs';
import { loadSlotManifest, readRepoDeclaration } from '../runtime/scripts/hfs/slot/slots.mjs';
import type { SlotManifest } from '../runtime/scripts/hfs/slot/manifest-shape.mjs';
import { byCodeUnit } from '../lint/order.mjs';
import { databasePrefix } from '../runtime/scripts/hfs/database/databases.mjs';

export class ScaffoldError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ScaffoldError';
    this.code = code;
  }
}

const KIT = '@starci/jest-preset';
/** The database decorator of platform/database, which takes the database name, and the token function exported beside it. */
const ENTITY_MANAGER_DECORATOR = 'InjectEntityManagerOf';
const CLOCK_START = '2026-01-01T00:00:00.000Z';
const PRINT_WIDTH = 120;
const INDENT = '    ';

// ------------------------------------------------------------------------------------------------ names

const words = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(/[\s_-]+/).filter(Boolean);
/** `member-profile` -> `MemberProfile`. */
export const pascalOf = (name: string): string => words(name).map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join('');
/** `InjectClock` -> `CLOCK`. */
const tokenNameOf = (decorator: string) => words(decorator.replace(/^Inject/, '')).map(word => word.toUpperCase()).join('_');
export const camelOf = (name: string): string => { const pascal = pascalOf(name); return pascal.charAt(0).toLowerCase() + pascal.slice(1); };

const SERVICE_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

// ------------------------------------------------------------------------------------------------ reading a service

/**
 * The shape of the service class of `text`: { className, dependencies, methods }.
 *   dependencies: in constructor order, either { kind: 'token', name, decorator, token, module, type } for an `@Inject*()` custom
 *   decorator (or `@Inject(TOKEN)`), or { kind: 'class', name, className, module } for a class-typed parameter.
 *   `type` is { text, imports: [{ name, module }] }, the parameter type and where each imported name of it comes from.
 */
/** The parameter type of a dependency: its text and where each imported name of it comes from. */
interface TypeInfo {
  readonly text: string;
  readonly imports: ReadonlyArray<{ readonly name: string; readonly module: string }>;
}

/**
 * A constructor dependency: an `@Inject*()` token, or a class-typed parameter. `token` is the name the doubles table matches; `tokenImport` is the
 * exported value a spec imports and `provide` the expression it provides the double under (both are `token` but for the database decorator:
 * `@InjectEntityManagerOf("core")` is provided under `CORE_ENTITY_MANAGER`).
 */
type ServiceDependency =
  | { readonly kind: 'token'; readonly name: string; readonly decorator: string; readonly token: string; readonly tokenImport: string; readonly provide: string; readonly module: string; readonly type: TypeInfo }
  | { readonly kind: 'class'; readonly name: string; readonly className: string; readonly module: string };

/** The shape of a service class: its name, constructor dependencies and public methods. */
export interface ServiceShape {
  readonly className: string;
  readonly dependencies: readonly ServiceDependency[];
  readonly methods: readonly string[];
}

function readServiceShape({ ts, fileName, text }: { ts: typeof TypeScript, fileName: string, text: string }): ServiceShape {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const imported = new Map<string, { module: string, imported: string }>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) imported.set(element.name.text, { module: statement.moduleSpecifier.text, imported: (element.propertyName ?? element.name).text });
  }
  const base = path.basename(fileName).replace(/\.service\.ts$/, '');
  const classes = source.statements.filter((statement): statement is TypeScript.ClassDeclaration & { name: TypeScript.Identifier } => ts.isClassDeclaration(statement) && statement.name !== undefined && (ts.getCombinedModifierFlags(statement) & ts.ModifierFlags.Export) !== 0 && statement.name.text.endsWith('Service'));
  const node = classes.find(candidate => candidate.name.text === `${pascalOf(base)}Service`) ?? classes[0];
  if (!node) throw new ScaffoldError('HFS_NEW_NO_SERVICE_CLASS', `${fileName} exports no class named *Service`);

  const typeOf = (annotation: TypeScript.TypeNode): TypeInfo => {
    const names = new Set<string>();
    const visit = (child: TypeScript.Node): void => { if (ts.isIdentifier(child) && imported.has(child.text)) names.add(child.text); ts.forEachChild(child, visit); };
    visit(annotation);
    return { text: annotation.getText(source), imports: [...names].map(name => ({ name, module: imported.get(name)!.module })) };
  };

  const dependencies: ServiceDependency[] = [];
  const constructor = node.members.find((member): member is TypeScript.ConstructorDeclaration => ts.isConstructorDeclaration(member));
  for (const parameter of constructor?.parameters ?? []) {
    if (!ts.isIdentifier(parameter.name) || !parameter.type) throw new ScaffoldError('HFS_NEW_UNTYPED_PARAMETER', `${fileName}: every constructor parameter needs a name and a type annotation`);
    const name = parameter.name.text;
    const decorator = (ts.getDecorators(parameter) ?? []).map(item => item.expression).find((expression): expression is TypeScript.CallExpression & { expression: TypeScript.Identifier } => ts.isCallExpression(expression) && ts.isIdentifier(expression.expression));
    if (decorator) {
      const callee = decorator.expression.text;
      if (callee === 'Inject') {
        const argument = decorator.arguments[0];
        if (!argument || !ts.isIdentifier(argument) || !imported.has(argument.text)) throw new ScaffoldError('HFS_NEW_TOKEN_UNKNOWN', `${fileName}: @Inject(...) of ${name} must name a token imported from a module`);
        dependencies.push({ kind: 'token', name, decorator: 'Inject', token: argument.text, tokenImport: argument.text, provide: argument.text, module: imported.get(argument.text)!.module, type: typeOf(parameter.type) });
        continue;
      }
      if (callee === ENTITY_MANAGER_DECORATOR) {
        // The token of a named database: `InjectEntityManagerOf("core")` is provided under `CORE_ENTITY_MANAGER`, the unique symbol exported beside the decorator.
        const argument = decorator.arguments[0];
        if (!imported.has(callee)) throw new ScaffoldError('HFS_NEW_TOKEN_UNKNOWN', `${fileName}: ${callee} is not imported, so the module that exports its token is unknown`);
        if (!argument || !ts.isStringLiteralLike(argument)) throw new ScaffoldError('HFS_NEW_TOKEN_UNKNOWN', `${fileName}: ${callee} of ${name} must name its database as a string literal, ${callee}("core")`);
        dependencies.push({ kind: 'token', name, decorator: callee, token: `${databasePrefix(argument.text)}_ENTITY_MANAGER`, tokenImport: `${databasePrefix(argument.text)}_ENTITY_MANAGER`, provide: `${databasePrefix(argument.text)}_ENTITY_MANAGER`, module: imported.get(callee)!.module, type: typeOf(parameter.type) });
        continue;
      }
      if (callee.startsWith('Inject')) {
        if (!imported.has(callee)) throw new ScaffoldError('HFS_NEW_TOKEN_UNKNOWN', `${fileName}: ${callee} is not imported, so the module that exports its token is unknown`);
        dependencies.push({ kind: 'token', name, decorator: callee, token: tokenNameOf(callee), tokenImport: tokenNameOf(callee), provide: tokenNameOf(callee), module: imported.get(callee)!.module, type: typeOf(parameter.type) });
        continue;
      }
    }
    const reference = ts.isTypeReferenceNode(parameter.type) && ts.isIdentifier(parameter.type.typeName) ? parameter.type.typeName.text : null;
    if (!reference || !imported.has(reference)) throw new ScaffoldError('HFS_NEW_DEPENDENCY_UNKNOWN', `${fileName}: parameter ${name} is neither an @Inject*() token nor an imported class; provide it by hand`);
    dependencies.push({ kind: 'class', name, className: reference, module: imported.get(reference)!.module });
  }

  const methods = node.members
    .filter((member): member is TypeScript.MethodDeclaration & { name: TypeScript.Identifier } => ts.isMethodDeclaration(member) && ts.isIdentifier(member.name) && !(ts.getCombinedModifierFlags(member) & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected | ts.ModifierFlags.Static)))
    .map(member => member.name.text);
  return { className: node.name.text, dependencies, methods };
}

// ------------------------------------------------------------------------------------------------ writing the spec

/** The doubles table of the slot manifest: which double a token takes, and the fallback. */
interface SpecDoubleTable {
  readonly doubles: ReadonlyArray<{ readonly token: string; readonly double: string }>;
  readonly fallback: { readonly token?: string; readonly double: string };
}

const tableOf = (manifest: SlotManifest): SpecDoubleTable => {
  const table: SpecDoubleTable | undefined = manifest.ruleParams?.be?.specDoubles;
  if (!table) throw new ScaffoldError('HFS_NEW_NO_DOUBLE_TABLE', 'the slot manifest has no ruleParams.be.specDoubles: refresh @starci/hfs');
  return table;
};

const doubleOf = (table: SpecDoubleTable, token: string) => table.doubles.find(entry => new RegExp(entry.token).test(token)) ?? table.fallback;

type TokenDependency = Extract<ServiceDependency, { kind: 'token' }>;

/** The code of one double, the kit names it uses, and whether it needs the shared clock. */
interface Emitted {
  readonly code: string;
  readonly uses?: readonly string[];
  readonly clock?: boolean;
  readonly note?: string;
}

/** One line of code per double kind; `clock` is the shared FakeClock of the build helper. */
const EMITTERS: Readonly<Record<string, (dependency: TokenDependency) => Emitted>> = {
  mockEntityManager: () => ({ code: 'mockEntityManager()', uses: ['mockEntityManager'] }),
  fakeTransaction: () => ({ code: 'fakeTransaction(mockEntityManager())', uses: ['fakeTransaction', 'mockEntityManager'] }),
  FakeClock: () => ({ code: 'clock', clock: true }),
  recordingEventBus: () => ({ code: 'recordingEventBus()', uses: ['recordingEventBus'] }),
  recordingQueueOutbox: () => ({ code: 'recordingQueueOutbox()', uses: ['recordingQueueOutbox'] }),
  fakeCache: () => ({ code: 'fakeCache(clock)', uses: ['fakeCache'], clock: true }),
  fakeLock: () => ({ code: 'fakeLock(clock)', uses: ['fakeLock'], clock: true }),
  fakeIds: () => ({ code: 'fakeIds()', uses: ['fakeIds'] }),
  builder: () => ({ code: '{}', note: 'the real values of the options this service reads: one case per flag branch' }),
  mock: (dependency) => ({ code: `mock<${dependency.type.text}>()`, uses: ['mock'] }),
};

/** The import line of `names` from `module`, wrapped at the print width the way prettier would. */
const importLine = (names: readonly string[], module: string, typeOnly = false): string => {
  const head = typeOnly ? 'import type' : 'import';
  const single = `${head} { ${names.join(', ')} } from "${module}"`;
  return single.length <= PRINT_WIDTH ? single : `${head} {\n${names.map(name => `${INDENT}${name},`).join('\n')}\n} from "${module}"`;
};

const compareModules = (a: string, b: string): number => {
  const rank = (module: string) => (module.startsWith('.') ? 2 : module.startsWith('@modules/') || module.startsWith('@features/') || module.startsWith('@tests/') ? 1 : 0);
  return rank(a) - rank(b) || a.localeCompare(b);
};

/** The spec skeleton of a service shape: text of `<name>.service.spec.ts`. */
function specSkeleton({ shape, serviceFile, manifest = loadSlotManifest() }: { shape: ServiceShape, serviceFile: string, manifest?: SlotManifest }): string {
  const table = tableOf(manifest);
  const subject = `./${path.basename(serviceFile).replace(/\.ts$/, '')}`;
  const kit = new Set<string>();
  const imports = new Map<string, Set<string>>();
  const typeImports = new Map<string, Set<string>>();
  const addImport = (map: Map<string, Set<string>>, module: string, name: string) => { if (!map.has(module)) map.set(module, new Set()); map.get(module)!.add(name); };
  let needsClock = false;

  const taken = new Set(['service', 'clock', 'moduleRef']);
  const variables: Array<{ variable: string, code: string, note?: string | undefined }> = [];
  const providers: Array<string | { provide: string, variable: string }> = [shape.className];
  const notes: string[] = [];
  for (const dependency of shape.dependencies) {
    if (dependency.kind === 'class') {
      addImport(imports, dependency.module, dependency.className);
      const variable = uniqueName(camelOf(dependency.name), taken);
      variables.push({ variable, code: `mock<${dependency.className}>()` });
      kit.add('mock');
      providers.push({ provide: dependency.className, variable });
      continue;
    }
    const entry = doubleOf(table, dependency.token);
    const emit = EMITTERS[entry.double];
    if (!emit) throw new ScaffoldError('HFS_NEW_DOUBLE_UNKNOWN', `the slot manifest names the double ${entry.double} for ${dependency.token}, which starci app add service | spec cannot write yet`);
    const made = emit(dependency);
    for (const name of made.uses ?? []) kit.add(name);
    if (made.clock) { needsClock = true; kit.add('FakeClock'); }
    addImport(imports, dependency.module, dependency.tokenImport);
    for (const type of dependency.type.imports) if (made.uses?.includes('mock')) addImport(typeImports, type.module, type.name);
    if (entry.double === 'FakeClock') { providers.push({ provide: dependency.provide, variable: 'clock' }); continue; }
    const variable = uniqueName(camelOf(dependency.name), taken);
    variables.push({ variable, code: made.code, note: made.note });
    if (made.note) notes.push(made.note);
    providers.push({ provide: dependency.provide, variable });
  }
  if (shape.dependencies.some(dependency => dependency.kind === 'token' && doubleOf(table, dependency.token).double === 'FakeClock')) needsClock = true;

  const lines: string[] = [];
  lines.push(importLine(['Test'], '@nestjs/testing'));
  if (kit.size) lines.push(importLine([...kit].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })), KIT));
  const modules = [...new Set([...imports.keys(), ...typeImports.keys()])].sort(compareModules);
  for (const module of modules) {
    if (imports.has(module)) lines.push(importLine([...imports.get(module)!].sort(byCodeUnit), module));
    if (typeImports.has(module)) lines.push(importLine([...typeImports.get(module)!].sort(byCodeUnit), module, true));
  }
  lines.push(`import { ${shape.className} } from "${subject}"`);
  lines.push('');

  const build: string[] = [];
  build.push('const build = async () => {');
  if (needsClock) build.push(`${INDENT}const clock = new FakeClock("${CLOCK_START}")`);
  for (const item of variables) {
    if (item.note) build.push(`${INDENT}// Fill in ${item.note}.`);
    build.push(`${INDENT}const ${item.variable} = ${item.code}`);
  }
  build.push(`${INDENT}const moduleRef = await Test.createTestingModule({`);
  build.push(`${INDENT}${INDENT}providers: [`);
  for (const provider of providers) build.push(`${INDENT}${INDENT}${INDENT}${typeof provider === 'string' ? provider : `{ provide: ${provider.provide}, useValue: ${provider.variable} }`},`);
  build.push(`${INDENT}${INDENT}],`);
  build.push(`${INDENT}}).compile()`);
  const returned = ['service: moduleRef.get(' + shape.className + ')', ...(needsClock ? ['clock'] : []), ...variables.map(item => item.variable)];
  const single = `${INDENT}return { ${returned.join(', ')} }`;
  if (single.length <= PRINT_WIDTH) build.push(single);
  else build.push(`${INDENT}return {`, ...returned.map(item => `${INDENT}${INDENT}${item},`), `${INDENT}}`);
  build.push('}');
  lines.push(...build, '');

  lines.push(`describe("${shape.className}", () => {`);
  if (shape.methods.length === 0) {
    lines.push(`${INDENT}it("is built by the testing module with its constructor dependencies", async () => {`);
    lines.push(`${INDENT}${INDENT}const { service } = await build()`);
    lines.push(`${INDENT}${INDENT}expect(service).toBeInstanceOf(${shape.className})`);
    lines.push(`${INDENT}})`);
  } else {
    shape.methods.forEach((method, index) => {
      if (index > 0) lines.push('');
      lines.push(`${INDENT}describe("${method}", () => {`);
      lines.push(`${INDENT}${INDENT}it("${method} has its first case written", async () => {`);
      lines.push(`${INDENT}${INDENT}${INDENT}const { service } = await build()`);
      lines.push(`${INDENT}${INDENT}${INDENT}expect(service.${method}).toBeInstanceOf(Function)`);
      lines.push(`${INDENT}${INDENT}})`);
      lines.push(`${INDENT}})`);
    });
  }
  lines.push('})');
  return `${lines.join('\n')}\n`;
}

function uniqueName(name: string, taken: Set<string>): string {
  let candidate = name;
  for (let counter = 2; taken.has(candidate); counter += 1) candidate = `${name}${counter}`;
  taken.add(candidate);
  return candidate;
}

// ------------------------------------------------------------------------------------------------ writing the service

/**
 * `--inject` entries: `InjectCache=@modules/integrations/cache:Cache` (a token dependency: decorator, the module that exports the
 * decorator and its token, the parameter type) or `ProbeCheckerService=@modules/platform/probes` (a class dependency).
 */
/** A parsed `--inject` entry: a token dependency or a class dependency. */
type InjectSpec =
  | { readonly kind: 'token'; readonly decorator: string; readonly args: string; readonly module: string; readonly type: string; readonly parameter: string }
  | { readonly kind: 'class'; readonly className: string; readonly module: string; readonly parameter: string };

function parseInject(entry: string): InjectSpec {
  const match = /^([A-Za-z][A-Za-z0-9]*)(?:\("([a-z][a-z0-9-]*)"\))?=([^:\s]+)(?::([A-Za-z][A-Za-z0-9<>, ]*))?$/.exec(entry);
  if (!match) throw new ScaffoldError('HFS_NEW_INJECT_INVALID', `--inject ${entry}: expected InjectName=<module>:<Type>, InjectEntityManagerOf("<database>")=<module>:EntityManager or ClassName=<module>`);
  const [, name = '', database, module = '', type] = match; // the pattern always captures the first and third groups
  if (database !== undefined && name !== ENTITY_MANAGER_DECORATOR) throw new ScaffoldError('HFS_NEW_INJECT_INVALID', `--inject ${entry}: only ${ENTITY_MANAGER_DECORATOR} takes an argument, the name of its database`);
  if (name === ENTITY_MANAGER_DECORATOR && database === undefined) throw new ScaffoldError('HFS_NEW_INJECT_INVALID', `--inject ${entry}: ${ENTITY_MANAGER_DECORATOR} names its database: ${ENTITY_MANAGER_DECORATOR}("core")=<module>:EntityManager`);
  if (name.startsWith('Inject')) {
    if (!type) throw new ScaffoldError('HFS_NEW_INJECT_INVALID', `--inject ${entry}: a token dependency names its type after a colon (InjectCache=<module>:Cache)`);
    return { kind: 'token', decorator: name, args: database === undefined ? '' : `"${database}"`, module, type, parameter: camelOf(type.replace(/<.*$/, '')) };
  }
  if (type) throw new ScaffoldError('HFS_NEW_INJECT_INVALID', `--inject ${entry}: a class dependency takes no type`);
  return { kind: 'class', className: name, module, parameter: camelOf(name) };
}

/** The text of a new `<name>.service.ts` with the given dependencies (parseInject results). */
function serviceSource({ name, dependencies = [] }: { name: string, dependencies?: readonly InjectSpec[] }): string {
  const className = `${pascalOf(name)}Service`;
  const values = new Map<string, Set<string>>();
  const types = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, module: string, item: string) => { if (!map.has(module)) map.set(module, new Set()); map.get(module)!.add(item); };
  add(values, '@nestjs/common', 'Injectable');
  for (const dependency of dependencies) {
    if (dependency.kind === 'token') { add(values, dependency.module, dependency.decorator); add(types, dependency.module, dependency.type.replace(/<.*$/, '')); } else add(values, dependency.module, dependency.className);
  }
  const lines = [];
  for (const module of [...new Set([...values.keys(), ...types.keys()])].sort(compareModules)) {
    if (values.has(module)) lines.push(importLine([...values.get(module)!].sort(byCodeUnit), module));
    if (types.has(module)) lines.push(importLine([...types.get(module)!].sort(byCodeUnit), module, true));
  }
  lines.push('', '@Injectable()', `/** The ${words(name).join(' ')} service: state what it decides in one sentence. */`);
  if (dependencies.length === 0) lines.push(`export class ${className} {}`);
  else {
    lines.push(`export class ${className} {`, `${INDENT}constructor(`);
    for (const dependency of dependencies) lines.push(dependency.kind === 'token' ? `${INDENT}${INDENT}@${dependency.decorator}(${dependency.args}) private readonly ${dependency.parameter}: ${dependency.type},` : `${INDENT}${INDENT}private readonly ${dependency.parameter}: ${dependency.className},`);
    lines.push(`${INDENT}) {}`, '}');
  }
  return `${lines.join('\n')}\n`;
}

// ------------------------------------------------------------------------------------------------ the commands

const loadTypeScript = (repoRoot: string): typeof TypeScript => {
  try { return createRequire(path.join(repoRoot, 'package.json'))('typescript'); } catch {
    throw new ScaffoldError('HFS_NEW_TYPESCRIPT_MISSING', `typescript is not installed under ${repoRoot}; run npm ci first, starci app add service | spec reads the constructor with the repository's own TypeScript`);
  }
};

const BE = 'be';

/** The declaration of the app at `appRoot` and its be side folder: starci app add service | spec run at the app root and writes into be/ only. */
const backEndOf = (appRoot: string, manifest = loadSlotManifest()) => {
  let repo;
  try { repo = readRepoDeclaration(manifest, appRoot); } catch (error) { throw new ScaffoldError('HFS_NEW_NO_HFS', `${appRoot} has no valid app hfs.json (${(error as Error).message})`); }
  if (!repo.sides) throw new ScaffoldError('HFS_NEW_NO_HFS', `${appRoot} is not the app root; run starci app add service | spec at the folder of hfs.json`);
  return { repo, beRoot: path.join(appRoot, BE) };
};

/** An app-relative path below be/ as a be-relative one; a path of the root or of fe/ is refused. */
const belowBackEnd = (input: string) => {
  const relative = input.split(path.sep).join('/').replace(/^\.\//, '').replace(/\/$/, '');
  if (!relative.startsWith(`${BE}/`)) throw new ScaffoldError('HFS_NEW_BACKEND_ONLY', `starci app add service | spec writes back-end services under be/; ${relative} is not below be/`);
  return relative.slice(BE.length + 1);
};

/** The slot check of a target: the manifest must own the path, else nothing is written. */
const requireSlot = (repoRoot: string, relative: string): void => {
  const explained = explainPath({ repoRoot, input: relative });
  if (explained.status === 'no-slot' || explained.status === 'ambiguous') throw new ScaffoldError('HFS_NEW_NO_SLOT', `${relative} is owned by no slot of the HFS manifest (${explained.status}); a service belongs in src/modules/{domain,platform,integrations}/<capability>/`);
};

const writeNew = (repoRoot: string, relative: string, text: string): string => {
  const target = path.join(repoRoot, relative);
  if (fs.existsSync(target)) throw new ScaffoldError('HFS_NEW_EXISTS', `${relative} already exists; starci app add service | spec never overwrites`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
  return relative;
};

/** `starci app add spec be/<file>.service.ts` at the app root: writes the spec skeleton of an existing service; returns the created app-relative paths. */
export function newSpec({ repoRoot: appRoot, file, ts, manifest = loadSlotManifest() }: { repoRoot: string, file: string, ts?: typeof TypeScript | undefined, manifest?: SlotManifest }): string[] {
  // A unit spec belongs to every back end (`capability-wiring`).
  const { beRoot: repoRoot } = backEndOf(appRoot, manifest);
  const relative = belowBackEnd(file);
  if (!relative.endsWith('.service.ts')) throw new ScaffoldError('HFS_NEW_NOT_A_SERVICE', `${relative} is not a *.service.ts file: only services have a unit spec`);
  const absolute = path.join(repoRoot, relative);
  if (!fs.existsSync(absolute)) throw new ScaffoldError('HFS_NEW_NO_SERVICE', `${relative} does not exist`);
  const specPath = relative.replace(/\.ts$/, '.spec.ts');
  requireSlot(repoRoot, specPath);
  const shape = readServiceShape({ ts: ts ?? loadTypeScript(appRoot), fileName: absolute, text: fs.readFileSync(absolute, 'utf8') });
  return [writeNew(repoRoot, specPath, specSkeleton({ shape, serviceFile: relative, manifest }))].map(created => `${BE}/${created}`);
}

/** `starci app add service be/<dir> <name> [--inject ...]` at the app root: writes the service and its spec skeleton; returns the created app-relative paths. */
export function newService({ repoRoot: appRoot, dir, name, inject = [], ts, manifest = loadSlotManifest() }: { repoRoot: string, dir: string, name: string, inject?: readonly string[], ts?: typeof TypeScript | undefined, manifest?: SlotManifest }): string[] {
  // The service and its unit spec belong to every back end (`capability-wiring`).
  const { beRoot: repoRoot } = backEndOf(appRoot, manifest);
  if (!SERVICE_NAME.test(name)) throw new ScaffoldError('HFS_NEW_NAME_INVALID', `the service name ${name} must be kebab-case (member-profile), without the .service suffix`);
  const relative = path.posix.join(belowBackEnd(dir), `${name}.service.ts`);
  requireSlot(repoRoot, relative);
  requireSlot(repoRoot, relative.replace(/\.ts$/, '.spec.ts'));
  for (const target of [relative, relative.replace(/\.ts$/, '.spec.ts')]) if (fs.existsSync(path.join(repoRoot, target))) throw new ScaffoldError('HFS_NEW_EXISTS', `${target} already exists; starci app add service | spec never overwrites`);
  const text = serviceSource({ name, dependencies: inject.map(parseInject) });
  const shape = readServiceShape({ ts: ts ?? loadTypeScript(appRoot), fileName: path.join(repoRoot, relative), text });
  const spec = specSkeleton({ shape, serviceFile: relative, manifest });
  return [writeNew(repoRoot, relative, text), writeNew(repoRoot, relative.replace(/\.ts$/, '.spec.ts'), spec)].map(created => `${BE}/${created}`);
}
