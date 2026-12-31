// contract.mts - what the parts of the tree of cards hand each other: the card and its sections, the three answers of a question about a name or a type, what a rule
// receives and returns, and the few pure helpers more than one part needs. A card is a pure function of one file's text, its extension and the code that reads it: it
// never names its file, a neighbour or what an import leads to. Whatever takes two files is joined from cards at each run.
import type { ArchitectureConfig, TypeScriptApi } from '../architecture/config.mjs';
import type { ArchitectureViolation, OwnerRoot } from '../architecture/hfs-graph.mjs';
import type { ArchitectureError } from '../architecture/typescript.mjs';
import type { CompilerOptions, Declaration, Diagnostic, Identifier, Node, SourceFile } from 'typescript';

// ------------------------------------------------------------------------------------------- places and paths

/** Where a node starts, 1-based, the comments before it left out: `placeOf`, never a character offset. */
export type Place = readonly [line: number, column: number];

/** A file by its path from the root of the app, posix, real case, links followed: `be/src/a.ts`, `packages/sdk/src/index.ts`. */
export type File = string;

/** A side by its folder from the root of the app: `be`, `fe`, or `.` when the checked folder is the root itself. */
export type Side = string;

export const placeOf = (source: SourceFile, node: Node): Place => {
  const at = source.getLineAndCharacterOfPosition(node.getStart(source));
  return [at.line + 1, at.character + 1];
};

/** The file a side-relative path (`src/a.ts`, `../packages/sdk/src/index.ts`) names. */
export const fileOnSide = (side: Side, rel: string): File => {
  const parts: string[] = [];
  for (const part of `${side}/${rel}`.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..' && parts.length > 0 && parts.at(-1) !== '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
};

/** The side-relative path of a file, or null when it lies outside the side: findings and the slot resolver speak in these. */
export const relOnSide = (side: Side, file: File): string | null => {
  if (side === '.') return file;
  return file.startsWith(`${side}/`) ? file.slice(side.length + 1) : null;
};

const SOURCE_NAME = /(\.d(?:\.[^./]+)?)?(\.[cm]?[jt]sx?)$/iu;

/** The part of a file's name its parse depends on (`.ts`, `.tsx`, `.d.mts`), lower case, or null when it is no source: the only thing of a path a card may rest on. */
export const sourceExtension = (file: string): string | null => {
  const found = SOURCE_NAME.exec(file);
  if (!found) return null;
  const last = (found[2] ?? '').toLowerCase();
  return found[1] !== undefined && /^\.[cm]?ts$/u.test(last) ? `.d${last}` : last;
};

// ------------------------------------------------------------------------------------------- the three answers

/** Why a question stops. Each is counted apart: the first is what an app can write to be read, the rest are values and forms nobody has to annotate. */
export type UnknownReason =
  /** A declaration with no written type that is none of the forms the reader knows. */
  | 'unwritten'
  /** A value inside a body whose type hangs on something the reader does not follow. */
  | 'value'
  /** A type parameter no argument shows. */
  | 'generic'
  /** A member or a key that is no literal. */
  | 'computed'
  /** Syntax a card keeps only by its kind (`unread`). */
  | 'syntax'
  /** An import that leads nowhere. */
  | 'unresolved'
  /** The name or the member is declared nowhere the cards show. */
  | 'undeclared'
  /** A chain of names comes back to itself, or a file adds to a global name the library may declare as well. */
  | 'ambiguous';

export interface Known<T> { readonly is: 'known'; readonly value: T }
/** The answer lies in an installed package, or, with `LIBRARY`, in the compiler's own library: `path` is what was asked of it. */
export interface Outside { readonly is: 'outside'; readonly package: string; readonly path: readonly string[] }
/** Not readable, and never to be taken for "no". */
export interface Unknown { readonly is: 'unknown'; readonly why: UnknownReason; readonly file: File; readonly at: Place }
export type Answer<T> = Known<T> | Outside | Unknown;

/** The `package` of a name the compiler's library declares (`Map`, `Promise`, `console`). */
export const LIBRARY = 'lib';

export const known = <T,>(value: T): Known<T> => ({ is: 'known', value });
export const outside = (name: string, path: readonly string[] = []): Outside => ({ is: 'outside', package: name, path });
export const unknown = (why: UnknownReason, file: File, at: Place): Unknown => ({ is: 'unknown', why, file, at });

/** What a rule asked the reader and what it was told: part of the coverage it returns, so a question that stopped is seen where the rule reports nothing. */
export interface Readings {
  readonly asked: number;
  readonly known: number;
  readonly outside: number;
  readonly unknown: number;
  readonly byReason: Readonly<Partial<Record<UnknownReason, number>>>;
  /** The first five that stopped, `<file>:<line>:<column> <reason>`. */
  readonly places: readonly string[];
}

export interface Tally {
  /** Counts one answer and hands it back. `key` names the question (`<file>#<call>`): asked twice under one key it counts once. */
  count<T>(key: string, answer: Answer<T>): Answer<T>;
  readings(): Readings;
}

export const createTally = (): Tally => {
  const seen = new Set<string>();
  const counts = { known: 0, outside: 0, unknown: 0 };
  const byReason: Partial<Record<UnknownReason, number>> = {};
  const places: string[] = [];
  return {
    count(key, answer) {
      if (seen.has(key)) return answer;
      seen.add(key);
      counts[answer.is] += 1;
      if (answer.is === 'unknown') {
        byReason[answer.why] = (byReason[answer.why] ?? 0) + 1;
        if (places.length < 5) places.push(`${answer.file}:${answer.at.join(':')} ${answer.why}`);
      }
      return answer;
    },
    readings: () => ({ asked: seen.size, ...counts, byReason: { ...byReason }, places: [...places] }),
  };
};

// ------------------------------------------------------------------------------------------- section `modules`

/** What a reference takes of its module: everything, or these names; `[imported, exported]`, the second only for a re-export by name. */
export interface Taken { readonly all: boolean; readonly names: readonly (readonly [imported: string, exported: string | null])[] }

export type ModuleForm = 'import' | 'export' | 'import-equals' | 'import-type' | 'dynamic' | 'require';

/** One reference to a module by a string literal, in the order of the text. */
export interface ModuleUse {
  readonly specifier: string;
  readonly form: ModuleForm;
  /** Where the string literal starts. */
  readonly at: Place;
  /** False for what the compiler erases: a type-only import or export, one whose names are all type-only, an import type. */
  readonly runtime: boolean;
  /** Of a namespace import the members it is asked for; `all` when the namespace is read by a computed key or handed on whole. */
  readonly takes: Taken;
}

/** `import(\`../messages/${locale}.json\`)`: every file below `head` whose name ends in `tail` (`leads` lists them; with none it is unproven). */
export interface ModuleFolder {
  readonly head: string;
  readonly tail: string;
  /** Where the template starts, the place of each reference, and where the `import()` starts, the place of the unproven dependency. */
  readonly at: Place;
  readonly call: Place;
}

export interface ModulesSection {
  /** Where the first token stands: the place of a finding about the file as a whole. */
  readonly start: Place;
  readonly uses: readonly ModuleUse[];
  readonly folders?: readonly ModuleFolder[];
  /** A dependency with no literal name: its kind in the words of the finding, and where the expression starts. */
  readonly unproven?: readonly { readonly kind: 'dynamic import()' | 'dynamic require()' | 'TypeScript import type'; readonly at: Place }[];
  /** `/// <reference path="…" />`: the compiler takes these files into its program. */
  readonly references?: readonly string[];
  /** Syntax errors, the message chain joined by line breaks. */
  readonly errors?: readonly { readonly message: string; readonly at: Place }[];
}

// ------------------------------------------------------------------------------------------- section `names`

/** `binding` is a name taken out of a destructuring pattern, which no rule counts as a variable declaration. */
export type DeclarationKind = 'function' | 'class' | 'variable' | 'binding' | 'enum' | 'type' | 'interface' | 'namespace';

/** One name declared by a statement of the file itself, never inside a function or a block, in the order of the text: merged declarations and overloads are a row each. */
export interface DeclarationRow {
  /** `default` for whatever carries `export default`, as the compiler names it. */
  readonly name: string;
  /** The name the file itself knows it by, when `name` is `default` and it has one: `Foo` of `export default function Foo`. */
  readonly local?: string;
  readonly kind: DeclarationKind;
  /** Where the declaration starts: the `VariableDeclaration` for a variable and for the names of its pattern, the statement with its modifiers for the rest. */
  readonly at: Place;
  /** It carries `export` (and no `default`), or `export default`. */
  readonly exported?: 'named' | 'default';
  /**
   * The declaration is only a second name: `const Y = X`, `const Y = X.y`, `type Y = X`, `interface Y extends X {}`, with no type parameter, argument or member.
   * `path` is X as written, `text` the source of the whole right side (what the finding quotes). Absent as soon as a wrapper (`as`, parentheses) stands around it.
   */
  readonly alias?: { readonly path: readonly string[]; readonly text: string };
}

/** One local name an import binds. */
export interface ImportRow {
  readonly local: string;
  /** The name it has in the module; `default`; `*` for the namespace; `=` for `import x = require()`. */
  readonly imported: string;
  readonly specifier: string;
}

/** One name the file exports, in the order of the text; `export *` stands in `stars`. The same name can come twice; the first is the one a finding points at. */
export type ExportRow = {
  readonly name: string;
  /** Where the declaration, the element of the list, or the statement (`default`, `* as`) starts. */
  readonly at: Place;
} & (
  /** `export const a`, `export default function b`: `local` is the `name` of its declaration row. */
  | { readonly by: 'declaration'; readonly local: string }
  /** `export { a }`, `export { a as b }`; `export default a` with a bare name, whose `by` is `default`. */
  | { readonly by: 'list' | 'default'; readonly local: string }
  /** `export default <expression>`. */
  | { readonly by: 'value' }
  /** `export { a as b } from 'm'`; `imported` is `*` for `export * as b from 'm'`. */
  | { readonly by: 'module'; readonly imported: string; readonly specifier: string }
);

export interface NamesSection {
  readonly declarations: readonly DeclarationRow[];
  readonly imports: readonly ImportRow[];
  readonly exports: readonly ExportRow[];
  /** `export * from`: the specifier and where the statement starts. */
  readonly stars?: readonly { readonly specifier: string; readonly at: Place }[];
  /** `export = a`. */
  readonly equals?: string;
  /** Names the file declares for every file: those of a file with no import and no export, and those of `declare global`. */
  readonly globals?: readonly string[];
}

// ------------------------------------------------------------------------------------------- section `shapes`

/**
 * A type as it is written. `to` is the index in `ShapesSection.declarations` of what a name means when this file declares it (a type parameter, a local type, a class of
 * the file); without it the name is an import or a global and `NameGraph.written` follows it. `readonly` and parentheses are left out.
 */
export type WrittenType =
  | { readonly is: 'name'; readonly path: readonly string[]; readonly to?: number; readonly args?: readonly WrittenType[] }
  | { readonly is: 'basic'; readonly name: 'string' | 'number' | 'boolean' | 'bigint' | 'symbol' | 'object' | 'void' | 'undefined' | 'null' | 'never' | 'unknown' | 'any' | 'this' }
  | { readonly is: 'literal'; readonly value: string | number | boolean }
  | { readonly is: 'union' | 'intersection' | 'tuple'; readonly parts: readonly WrittenType[] }
  | { readonly is: 'array' | 'keyof'; readonly of: WrittenType }
  | { readonly is: 'index'; readonly of: WrittenType; readonly key: WrittenType }
  /** `typeof a.b`. */
  | { readonly is: 'typeof'; readonly path: readonly string[]; readonly to?: number }
  /** `import('m').A`, and `typeof import('m')` with an empty path. */
  | { readonly is: 'import'; readonly specifier: string; readonly path: readonly string[]; readonly args?: readonly WrittenType[]; readonly value?: true }
  | { readonly is: 'object'; readonly members: readonly MemberShape[] }
  /** `(a: A) => B`; `declaration` is a `FunctionShape` without a body. */
  | { readonly is: 'function'; readonly declaration: number; readonly constructs?: true }
  /** `x is A`, `asserts x is A`, `asserts x`: `parameter` is its place in the list, -1 for `this`. */
  | { readonly is: 'guard'; readonly parameter: number; readonly type?: WrittenType; readonly asserts?: true }
  /** A conditional, a mapped, a template type, `infer`: the name of its `SyntaxKind`. */
  | { readonly is: 'unread'; readonly syntax: string };

/** What a test proves of a name where it stands: `call` is a guard called with the name on whose true side it is, `instance` the class of an `instanceof`. */
export type Narrowing = { readonly by: 'call'; readonly call: number } | { readonly by: 'instance'; readonly class: Expr };

/** An expression as far as a type can hang on it. Parentheses, `!`, `satisfies` and all but the last part of a comma are left out. */
export type Expr =
  /** `to` as in `WrittenType`: what this file declares, a parameter and a local included; without it an import or a global. */
  | { readonly is: 'name'; readonly name: string; readonly to?: number; readonly narrowed?: readonly Narrowing[] }
  | { readonly is: 'this' | 'super' }
  /** `a.b`, `a?.b`, `a['b']`. */
  | { readonly is: 'member'; readonly of: Expr; readonly name: string }
  /** `a[key]` with a key that is no literal. */
  | { readonly is: 'element'; readonly of: Expr; readonly key: Expr }
  /** A row of `ShapesSection.calls`. */
  | { readonly is: 'call'; readonly call: number }
  /** `import('m')`, which is no row of `calls`. */
  | { readonly is: 'import'; readonly specifier: string }
  | { readonly is: 'await' | 'spread'; readonly of: Expr }
  /** A literal up to 200 characters; a longer one is `unread`. */
  | { readonly is: 'literal'; readonly value: string | number | boolean | null }
  | { readonly is: 'object'; readonly members: readonly MemberShape[]; readonly spreads?: readonly Expr[]; readonly const?: true }
  | { readonly is: 'array'; readonly items: readonly Expr[]; readonly const?: true }
  /** A function or a class written in place, by its index in `ShapesSection.declarations`. */
  | { readonly is: 'function' | 'class'; readonly declaration: number }
  /** `a ? b : c` without the condition, `a ?? b`, `a || b`; of `a && b` only `b`. */
  | { readonly is: 'either'; readonly parts: readonly Expr[] }
  /** `a as T`; `as const` is the `const` of a literal. */
  | { readonly is: 'as'; readonly of: Expr; readonly type: WrittenType }
  /** Anything else, by the name of its `SyntaxKind`. */
  | { readonly is: 'unread'; readonly syntax: string };

export interface DecoratorShape { readonly of: Expr; readonly args?: readonly Expr[]; readonly at: Place }

/** A member of a class, an interface, a type literal or an object literal, in the order of the text; overloads are a row each. */
export interface MemberShape {
  /** An identifier or a string literal, `#name` for a private one, null for a computed or a numeric name and for a signature without a name. */
  readonly name: string | null;
  /** Where its name starts (the member itself when it has none). */
  readonly at: Place;
  /** `parameter` is a constructor parameter that declares a member. */
  readonly form: 'method' | 'property' | 'getter' | 'setter' | 'parameter' | 'constructor' | 'call' | 'construct' | 'index';
  /** The `FunctionShape` of a method, an accessor, a constructor or a signature, or the parameter of `parameter`. */
  readonly declaration?: number;
  /** The written type of a property, or of what an index signature gives. */
  readonly type?: WrittenType;
  /** The initializer of a property; the value of `a: b` and of `{ a }`. */
  readonly value?: Expr;
  readonly static?: true;
  readonly decorators?: readonly DecoratorShape[];
}

/** What every declaration of the file has. `in` is the nearest declaration around it that is a function or a class; absent at the top and in a block of the top. */
interface Declared {
  /** Null when it has none; `default` for the function or class of an `export default` without a name. */
  readonly name: string | null;
  readonly at: Place;
  readonly in?: number;
  /** Declared by a statement of the file itself: the name is what `names` lists. */
  readonly top?: true;
}

/** A variable or a parameter. With a destructuring pattern `name` is null and its names are `binding` rows. */
export interface ValueShape extends Declared {
  readonly is: 'variable' | 'parameter';
  readonly type?: WrittenType;
  /** The initializer, or the default of a parameter. */
  readonly value?: Expr;
  /** The variable of a `for … of`: what is run over. */
  readonly each?: Expr;
  readonly rest?: true;
}

/** One element of a pattern: member `key` of declaration `of` (a pattern inside a pattern is a `binding` without a name). `rest` holds what is left. */
export interface BindingShape extends Declared {
  readonly is: 'binding';
  readonly of: number;
  readonly key: string | number | null;
  readonly value?: Expr;
  readonly rest?: true;
}

export interface TypeParameterShape extends Declared {
  readonly is: 'type-parameter';
  readonly constraint?: WrittenType;
  readonly default?: WrittenType;
}

/** Every function of the file, signatures without a body included: a rule names it by its file and its index. */
export interface FunctionShape extends Declared {
  readonly is: 'function';
  readonly form: 'function' | 'arrow' | 'method' | 'getter' | 'setter' | 'constructor' | 'signature';
  readonly body: boolean;
  /** Indexes of its parameters, without a `this` parameter, and of its type parameters. */
  readonly parameters: readonly number[];
  readonly types?: readonly number[];
  readonly result?: WrittenType;
  /** What it returns, by `return` or as the expression of an arrow, when it has a body and no written result; empty when it returns nothing. */
  readonly returns?: readonly Expr[];
  readonly async?: true;
  readonly generator?: true;
  /** Set when it is a method, of a class or of an object literal, or the initializer of a class property: the name and the place of that member. */
  readonly member?: { readonly name: string | null; readonly at: Place };
}

export interface ClassShape extends Declared {
  readonly is: 'class';
  readonly types?: readonly number[];
  /** `extends X<A>`: any expression, a call such as `Flow.Cell({ … })` included. */
  readonly extends?: { readonly of: Expr; readonly args?: readonly WrittenType[] };
  readonly implements?: readonly WrittenType[];
  readonly members: readonly MemberShape[];
  readonly decorators?: readonly DecoratorShape[];
}

export interface InterfaceShape extends Declared {
  readonly is: 'interface';
  readonly types?: readonly number[];
  readonly extends?: readonly WrittenType[];
  readonly members: readonly MemberShape[];
}

export interface TypeShape extends Declared {
  readonly is: 'type';
  readonly types?: readonly number[];
  readonly type: WrittenType;
}

export interface EnumShape extends Declared {
  readonly is: 'enum';
  /** Member and value, null when it is no literal. */
  readonly members: readonly (readonly [name: string, value: string | number | null])[];
}

export type DeclarationShape = ValueShape | BindingShape | TypeParameterShape | FunctionShape | ClassShape | InterfaceShape | TypeShape | EnumShape;

/** One call, `super()` included, `new` (`form` new) or tagged template (`form` tag, no arguments). */
export interface CallShape {
  readonly of: Expr;
  readonly args: readonly Expr[];
  readonly types?: readonly WrittenType[];
  readonly at: Place;
  /**
   * The function whose body holds it, with no other function and no class between. Absent for a default of a parameter, a field initializer, a decorator, what a class
   * extends, and what stands outside every function.
   */
  readonly in?: number;
  readonly form?: 'new' | 'tag';
}

export interface ShapesSection {
  readonly declarations: readonly DeclarationShape[];
  /** In the order of the text, outer before inner. */
  readonly calls: readonly CallShape[];
  /** The expression of `export default <expression>`. */
  readonly default?: Expr;
}

/** The declarations of the file itself under one name (of a default export its `local`): what a `NamedDeclaration` of the name graph is in `shapes`. */
export const topShapes = (shapes: ShapesSection, name: string): number[] => shapes.declarations.flatMap((item, index) => (item.top && item.name === name ? [index] : []));

/** The module and the name an expression is imported by, when it is a name an import binds or `ns.name` of a namespace import; `module` is the specifier as written. */
export const importedAs = (names: NamesSection, expr: Expr): { readonly module: string; readonly name: string } | null => {
  const root = expr.is === 'member' ? expr.of : expr;
  if (root.is !== 'name' || root.to !== undefined) return null;
  const row = names.imports.find(item => item.local === root.name);
  if (!row) return null;
  if (expr.is !== 'member') return { module: row.specifier, name: row.imported };
  return row.imported === '*' ? { module: row.specifier, name: expr.name } : null;
};

// ------------------------------------------------------------------------------------------- the card and its reader

/** The sections of a card. A family of rules that needs another fact adds a section here, with a reader of its own; it widens none of these for itself. */
export interface Sections { modules: ModulesSection; names: NamesSection; shapes: ShapesSection }
export type SectionId = keyof Sections;
export type Card<K extends SectionId = SectionId> = Readonly<Pick<Sections, K>>;

/** The names of one file, bound without its imports and without a library. */
export interface Lexical {
  /** The declarations in this file of what `name` means where it stands: an import binding, a parameter, a local. Empty when the file declares none. */
  declarationsOf(name: Identifier): readonly Declaration[];
  /** The syntax errors of the file. */
  errors(): readonly Diagnostic[];
}

/** What a section is read from. `source` has its parents set; its file name is invented and says nothing but the extension. */
export interface SectionInput { readonly ts: TypeScriptApi; readonly source: SourceFile; readonly lexical: Lexical }

/** One section: a pure function. Its version is the digest of the module that exports it and of what that module imports, so the module imports little. */
export interface SectionReader<K extends SectionId = SectionId> { readonly id: K; read(input: SectionInput): Sections[K] }

/** The text of one file and its `sourceExtension`. */
export interface SourceText { readonly text: string; readonly extension: string }

const LEXICAL_OPTIONS = { noLib: true, noResolve: true, allowJs: true, types: [] } satisfies CompilerOptions;

/** Whether a file can only be bound alone: its names, or some of them, are global and would meet those of its neighbours. */
const isBoundAlone = (ts: TypeScriptApi, source: SourceFile): boolean => source.isDeclarationFile || !ts.isExternalModule(source)
  || source.statements.some(statement => ts.isModuleDeclaration(statement) && (statement.flags & ts.NodeFlags.GlobalAugmentation) !== 0);

const bind = (ts: TypeScriptApi, sources: readonly SourceFile[]): Lexical[] => {
  const byName = new Map(sources.map(source => [source.fileName, source]));
  const host = { ...ts.createCompilerHost(LEXICAL_OPTIONS), getSourceFile: (file: string) => byName.get(file), fileExists: (file: string) => byName.has(file), readFile: () => undefined };
  const program = ts.createProgram([...byName.keys()], LEXICAL_OPTIONS, host);
  const checker = program.getTypeChecker();
  return sources.map(source => ({
    errors: () => program.getSyntacticDiagnostics(source),
    declarationsOf(name) {
      const parent = name.parent;
      let symbol = checker.getSymbolAtLocation(name);
      if (ts.isShorthandPropertyAssignment(parent) && parent.name === name) symbol = checker.getShorthandAssignmentValueSymbol(parent);
      else if (ts.isExportSpecifier(parent) && (parent.propertyName ?? parent.name) === name) symbol = checker.getExportSpecifierLocalTargetSymbol(parent);
      return (symbol?.declarations ?? []).filter(declaration => declaration.getSourceFile() === source);
    },
  }));
};

/**
 * What the sections of `files` are read from, in their order. Files are bound together, which costs a third of binding them one by one; the answers are those of each
 * file alone. A caller hands over some 200 at a time and lets go of what it got before it asks for more.
 */
export const sectionInputs = (ts: TypeScriptApi, files: readonly SourceText[]): SectionInput[] => {
  const sources = files.map(({ text, extension }, index) => ts.createSourceFile(`/${index}${extension}`, text, ts.ScriptTarget.Latest, true));
  const together = sources.filter(source => !isBoundAlone(ts, source));
  const lexicals = new Map<SourceFile, Lexical>();
  bind(ts, together).forEach((lexical, index) => { lexicals.set(together[index] as SourceFile, lexical); });
  return sources.map(source => ({ ts, source, lexical: lexicals.get(source) ?? bind(ts, [source])[0] as Lexical }));
};

/** `tree/read-card.mts` `readCards`: the asked sections of each file, in the order of `files`. */
export type ReadCards = <K extends SectionId>(ts: TypeScriptApi, files: readonly SourceText[], sections: readonly K[]) => Card<K>[];
/** `tree/read-card.mts` `sectionVersions`: the digest of the code that reads each section, contract included. */
export type SectionVersions = () => Readonly<Record<SectionId, string>>;

// ------------------------------------------------------------------------------------------- which files there are

export interface TreeProject {
  /** The tsconfig, and the folder it lies in (empty for the root of the app). */
  readonly file: File;
  readonly folder: string;
  readonly side: Side;
  readonly options: CompilerOptions;
  /** The files its globs and lists name, build artifacts left out. */
  readonly roots: readonly File[];
}

export interface Inventory {
  /** The root of the app, absolute and with its links followed. */
  readonly root: string;
  /** Every source file below the root Git tracks or would take in, the generated ones (`__generated__`) and what a project names; the absolute path of each. */
  readonly files: ReadonlyMap<File, string>;
  /** Every folder that holds one of them, at any depth. */
  readonly folders: ReadonlySet<string>;
  /** In the order the configuration names them, project references behind. A tsconfig that cannot be read is left out: the machine reports it. */
  readonly projects: readonly TreeProject[];
  /** The file an absolute path names after its links are followed, or null when it lies outside the app. It need not be in `files`. */
  fileOf(absolute: string): File | null;
  /** Changes with the names of the files and with every file that settles where an import leads: tsconfig files and what they extend, package.json files, the lockfile. */
  readonly key: string;
}

export interface InventoryInput {
  readonly root: string;
  readonly ts: TypeScriptApi;
  readonly sides: readonly { readonly side: Side; readonly config: ArchitectureConfig }[];
}
/** `tree/inventory.mts` `readInventory`. */
export type ReadInventory = (input: InventoryInput) => Inventory;

// ------------------------------------------------------------------------------------------- the store

export interface Cards {
  has(file: File): boolean;
  /** Throws for a file without a card and for a section the tree was not opened with: the caller is wrong, never the app. */
  get<K extends SectionId>(file: File, section: K): Sections[K];
}

export interface TreeStats { readonly files: number; readonly read: number; readonly kept: number; readonly seconds: number; readonly bytes: number; readonly folder: string }

export interface Tree {
  readonly cards: Cards;
  /** The sha256 of the text each card was read from: what a verdict that used the card rests on. */
  readonly hashes: ReadonlyMap<File, string>;
  readonly stats: TreeStats;
  /** The card of a text that is not on disk (a staged one), read in this process and never kept. */
  cardOf(file: File, text: string): Card;
}

export interface OpenTreeInput {
  readonly ts: TypeScriptApi;
  /** The module `ts` was loaded from: each worker loads it again, and its digest is part of the key. */
  readonly compiler: string;
  readonly inventory: Pick<Inventory, 'files'>;
  readonly sections: readonly SectionId[];
  /** Where the cards are kept. Null keeps nothing. */
  readonly folder: string | null;
  /** 0 reads in this process, whatever there is to read. */
  readonly workers: number;
}
/** `tree/store.mts` `openTree`. */
export type OpenTree = (input: OpenTreeInput) => Promise<Tree>;

// ------------------------------------------------------------------------------------------- where an import leads

/** One import between two files of the side's graph. */
export interface ImportLink {
  readonly from: File;
  readonly to: File;
  /** Its index in `ModulesSection.uses` of `from`; -1 for a file of a `ModuleFolder`. */
  readonly use: number;
  readonly specifier: string;
  readonly at: Place;
  readonly runtime: boolean;
  /** It is an `export … from`. */
  readonly reexport: boolean;
}

export interface ImportGraph {
  readonly side: Side;
  /** The production sources the programs of the side hold, sorted as the machine sorts them. */
  readonly files: ReadonlySet<File>;
  /** For each of them its links, in the order of the text; a file that imports itself has that link too. */
  readonly links: ReadonlyMap<File, readonly ImportLink[]>;
  /**
   * Where a specifier written in `from` leads: a file (`known`), a package, or nothing (`unresolved`, placed at the first line). A file of the graph is answered with the
   * options of its project, any other (a spec) with those of the first project.
   */
  lead(from: File, specifier: string): Answer<File>;
  /** The findings the walk itself makes, paths side-relative: the `ARCH_INTERNAL_IMPORT_*`, `ARCH_PACKAGE_*` and `ARCH_DYNAMIC_DEPENDENCY_UNPROVEN` codes. */
  readonly problems: readonly ArchitectureError[];
}

export interface LeadsInput {
  readonly ts: TypeScriptApi;
  readonly side: Side;
  readonly config: ArchitectureConfig;
  readonly inventory: Inventory;
  readonly cards: Pick<Cards, 'has' | 'get'>;
}
/** `tree/leads.mts` `readImportGraph`. */
export type ReadImportGraph = (input: LeadsInput) => ImportGraph;

/** A file of the side, placed by the slot manifest: `rel` is what a finding and the resolver call it, `file` what cards and links call it. */
export interface SideFile {
  readonly rel: string;
  readonly file: File;
  readonly slot: string | null;
  readonly status: string;
  readonly tier: string | null;
  readonly owner: ReturnType<ArchitectureConfig['hfs']['ownerOf']>;
}

/** A link between two different files of the side, by `rel`. */
export interface SideEdge extends Omit<ImportLink, 'from' | 'to'> { readonly from: string; readonly to: string }

/** `HfsGraph` without a syntax tree: the same files, owners and edges in the same order. */
export interface SideGraph {
  readonly side: Side;
  readonly profile: string;
  readonly resolver: ArchitectureConfig['hfs'];
  readonly files: ReadonlyMap<string, SideFile>;
  readonly edges: readonly SideEdge[];
  readonly unit: (rel: string) => string | null;
  readonly ownerRoots: ReadonlyMap<string, OwnerRoot>;
}
/** `tree/leads.mts` `sideGraphOf`. */
export type SideGraphOf = (config: ArchitectureConfig, graph: ImportGraph) => SideGraph;

// ------------------------------------------------------------------------------------------- what a name ends at

/** The declarations one name stands for, all in one file: its rows in `names.declarations`. */
export interface NamedDeclaration {
  readonly file: File;
  /** The name it is declared by, as the compiler calls the symbol: `default` for whatever carries `export default`, and for `export default <expression>`. */
  readonly name: string;
  /** The rows of this name, by index; empty for `export default <expression>`. */
  readonly rows: readonly number[];
}

/** What a dotted name ends at: a declaration and the members asked of it (a value's, a class's, an enum's), or a whole module, for a namespace import nothing is asked of. */
export type Ending =
  | { readonly to: 'declaration'; readonly declaration: NamedDeclaration; readonly rest: readonly string[] }
  | { readonly to: 'module'; readonly file: File };

/** An `unknown` of the name graph is placed at the export row it stopped at, at the first line where there is none. */
export interface NameGraph {
  /** What a name a file exports ends at, through lists, `from`, `export *` and import bindings. */
  exported(file: File, name: string): Answer<Ending>;
  /**
   * Every name the file exports, stars followed: own names first, then those of each star, all in the order of the text; the first of two of one name stands, as with the
   * compiler. A star never gives `default`, and one that leads into a package adds nothing here.
   */
  exportsOf(file: File): readonly { readonly name: string; readonly ending: Answer<Ending> }[];
  /**
   * What `a.b.c` written at the top of a file ends at. The caller has looked for a local `a` already (`to` in `shapes`). A name neither the file nor another's `globals`
   * declare is the library's (`outside`, `LIBRARY`).
   */
  written(file: File, path: readonly string[]): Answer<Ending>;
  /** What `a.b` ends at in the module a specifier names: `import('m').a.b`. */
  through(file: File, specifier: string, path: readonly string[]): Answer<Ending>;
}

export interface NamesInput { readonly cards: Pick<Cards, 'has' | 'get'>; readonly lead: ImportGraph['lead'] }
/** `tree/names.mts` `joinNames`. */
export type JoinNames = (input: NamesInput) => NameGraph;

// ------------------------------------------------------------------------------------------- the reader of written types

/** A declaration by its file and its index in `ShapesSection.declarations`. */
export interface DeclarationId { readonly file: File; readonly index: number }
export const declarationKey = ({ file, index }: DeclarationId): string => `${file}#${index}`;

/** A type the reader made; it holds more than this, so a caller hands it back as it got it. */
export interface TypeView {
  /** The classes and interfaces of the cards it names, also for a class used as a value; of a union those of every part. Empty for any other type, a `Promise` included. */
  readonly declarations: readonly DeclarationId[];
  /** It is a union of more than one type, `null` and `undefined` not counted. */
  readonly union: boolean;
}

export interface WrittenReader {
  /** The type of an expression of `file`. */
  typeOf(file: File, expr: Expr): Answer<TypeView>;
  /** The declarations of a member, a base class's when the class has none, and its type. */
  memberOf(type: TypeView, name: string): Answer<{ readonly declarations: readonly DeclarationId[]; readonly type: Answer<TypeView> }>;
  /**
   * The functions with a body in the cards that call `call` of `file` can run. Known and empty when it is certain that there is none: an interface method, an abstract
   * one, a callback parameter. `new` and `super()` run the constructor.
   */
  callee(file: File, call: number): Answer<readonly DeclarationId[]>;
}

export interface WrittenInput { readonly cards: Pick<Cards, 'has' | 'get'>; readonly names: NameGraph }
/** `tree/written.mts` `readWritten`. */
export type ReadWritten = (input: WrittenInput) => WrittenReader;

// ------------------------------------------------------------------------------------------- what a rule receives and returns

export interface RuleInput {
  readonly side: Side;
  readonly config: ArchitectureConfig;
  readonly graph: SideGraph;
  readonly imports: ImportGraph;
  readonly cards: Pick<Tree, 'cards' | 'cardOf'>;
  readonly names: NameGraph;
  readonly written: WrittenReader;
}

/** What a rule returns, as before the tree; one that asked the reader adds its `readings`. */
export interface RuleAnswer {
  readonly violations: ArchitectureViolation[];
  readonly coverage: { readonly status: string; readonly readings?: Readings; readonly [counter: string]: unknown };
}
export type Rule = (input: RuleInput) => RuleAnswer;

// ------------------------------------------------------------------------------------------- the parts put together

export interface SidesInput extends InventoryInput, Pick<OpenTreeInput, 'compiler' | 'folder' | 'workers'> {}

export interface SidesRead {
  readonly inventory: Inventory;
  readonly tree: Tree;
  /** What the rules of each side receive. */
  readonly inputs: ReadonlyMap<Side, RuleInput>;
}
/** `tree/sides.mts` `readSides`: the file list, the cards, then for each side its graph, its names and its reader. */
export type ReadSides = (input: SidesInput) => Promise<SidesRead>;

/** What the rules on cards say of one side, the paths of its findings side-relative. */
export interface SideJudgement {
  readonly violations: readonly ArchitectureViolation[];
  readonly errors: readonly ArchitectureError[];
  /** By the name of the rule's check, as in the coverage of the machine (`backgroundUnowned`). */
  readonly coverage: Readonly<Record<string, RuleAnswer['coverage']>>;
}
/** `tree/judge.mts` `judgeTree`: `readSides`, then every rule that reads cards. */
export type JudgeTree = (input: SidesInput) => Promise<ReadonlyMap<Side, SideJudgement>>;
