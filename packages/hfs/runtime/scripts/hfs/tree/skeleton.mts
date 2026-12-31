// skeleton.mts - what stays of a file once its parse is dropped: what it imports, exports and declares, down to the members of its classes and the values and types
// written outside a function body. A body leaves only the modules it names. Nothing here depends on another file.

/** Where a node starts, comments before it left out: line * 4096 + column, both 1-based. One number, for a tree holds hundreds of thousands. */
export type At = number;
const COLUMNS = 4096;
export const atOf = (line: number, column: number): At => line * COLUMNS + Math.min(column, COLUMNS - 1);
export const placeOf = (at: At): { line: number; column: number } => ({ line: Math.floor(at / COLUMNS), column: at % COLUMNS });

/** A name as it is written, dotted: `Repository`, `typeorm.Repository`, `this.items`. */
export type Path = string;

/** A type as it is written; parentheses are left out. */
export type Written =
  | { readonly is: 'name'; readonly name: Path; readonly args?: readonly Written[] }
  /** `string`, `void`, `any`, `this` and their like. */
  | { readonly is: 'basic'; readonly name: string }
  | { readonly is: 'literal'; readonly value: string | number | boolean | null }
  | { readonly is: 'union' | 'intersection' | 'tuple'; readonly parts: readonly Written[]; readonly readonly?: true }
  | { readonly is: 'array'; readonly of: Written; readonly readonly?: true }
  | { readonly is: 'object'; readonly members: readonly Member[] }
  | { readonly is: 'function'; readonly parameters: readonly Parameter[]; readonly result?: Written }
  | { readonly is: 'typeof'; readonly name: Path }
  /** `import('m').A`. */
  | { readonly is: 'import'; readonly specifier: string; readonly name: Path; readonly args?: readonly Written[] }
  /** `keyof T`, `T[K]`, a mapped, conditional or template type: the types written in it. */
  | { readonly is: 'other'; readonly syntax: string; readonly parts: readonly Written[] };

/** An expression written outside a function body. Parentheses are left out, and `!`, `satisfies` and `as` leave `cast`. */
export type Value = { readonly at: At; readonly cast?: true } & (
  | { readonly is: 'name'; readonly name: Path }
  | { readonly is: 'literal'; readonly value: string | number | boolean | null }
  | { readonly is: 'call' | 'new'; readonly of: Value; readonly args: readonly Value[]; readonly types?: readonly Written[] }
  | { readonly is: 'object'; readonly entries: readonly Entry[]; readonly spreads?: readonly Value[] }
  | { readonly is: 'array'; readonly items: readonly Value[] }
  | { readonly is: 'spread' | 'await'; readonly of: Value }
  /** `gives`: the expression of an arrow without a block, or what the `return` at the end of the body gives. */
  | { readonly is: 'function'; readonly parameters: readonly Parameter[]; readonly result?: Written; readonly gives?: Value }
  | { readonly is: 'class'; readonly class: Class }
  /** A member of something that is no name: `defineModule().Class`. */
  | { readonly is: 'member'; readonly of: Value; readonly name: string }
  | { readonly is: 'other'; readonly syntax: string }
);

export interface Entry { readonly name: string | null; readonly at: At; readonly value: Value }

export interface Decorator { readonly name: Path; readonly at: At; readonly args?: readonly Value[] }

export interface Parameter {
  /** Null for a pattern. */
  readonly name: string | null;
  readonly at: At;
  /** Where its name stands, when a decorator or a modifier comes first. */
  readonly nameAt?: At;
  readonly type?: Written;
  readonly optional?: true;
  readonly value?: Value;
  readonly decorators?: readonly Decorator[];
  /** Of a constructor parameter that declares a member. */
  readonly access?: Access;
  readonly readonly?: true;
}

export type Access = 'public' | 'protected' | 'private';

export interface Member {
  /** An identifier or a literal, `#name` for a private one, null for a computed name and for a signature without one. */
  readonly name: string | null;
  readonly at: At;
  /** Where its name stands, when a decorator or a modifier comes first. */
  readonly nameAt?: At;
  readonly form: 'method' | 'property' | 'getter' | 'setter' | 'constructor' | 'call' | 'construct' | 'index';
  /** Of a property its type, of the rest what it returns. */
  readonly type?: Written;
  readonly value?: Value;
  readonly parameters?: readonly Parameter[];
  readonly decorators?: readonly Decorator[];
  readonly access?: Access;
  readonly static?: true;
  readonly readonly?: true;
  readonly abstract?: true;
  readonly override?: true;
  readonly optional?: true;
  /** It has a body. */
  readonly body?: true;
  /** Of a static method of a `@Module` class: the expression of the `return` its body ends in. A name bound by a statement before it is a name and no more. */
  readonly gives?: Value;
}

export interface Class {
  /** Null for a class without a name. */
  readonly name: string | null;
  readonly at: At;
  readonly abstract?: true;
  readonly types?: readonly string[];
  /** `extends X<A>`: X can be any expression, a call such as `defineModule<X>()` included. */
  readonly extends?: { readonly value: Value; readonly args?: readonly Written[] };
  readonly implements?: readonly Written[];
  readonly decorators?: readonly Decorator[];
  readonly members: readonly Member[];
}

/** One name declared by a statement of the file itself, in the order of the text; overloads and merged declarations are one each. */
export type Declaration = {
  /** `default` for `export default` of a function or class without a name. */
  readonly name: string;
  readonly at: At;
  /** Where its name stands, when a keyword or a decorator comes first. */
  readonly nameAt?: At;
  /** It carries `export`, or `export default`. */
  readonly exported?: 'named' | 'default';
  readonly types?: readonly string[];
} & (
  /** `of` is the key of a name taken out of a destructuring pattern, whose right side is `value`. */
  | { readonly is: 'variable'; readonly keyword: 'const' | 'let' | 'var' | 'using'; readonly type?: Written; readonly value?: Value; readonly of?: string }
  /** `gives`: what the `return` at the end of its body gives. */
  | { readonly is: 'function'; readonly parameters: readonly Parameter[]; readonly result?: Written; readonly body?: true; readonly gives?: Value; readonly async?: true }
  | { readonly is: 'class'; readonly class: Class }
  | { readonly is: 'interface'; readonly extends?: readonly Written[]; readonly members: readonly Member[] }
  | { readonly is: 'type'; readonly type: Written }
  /** Member and value, null when it is no literal. */
  | { readonly is: 'enum'; readonly const?: true; readonly members: readonly { readonly name: string; readonly at: At; readonly value: string | number | null }[] }
  | { readonly is: 'namespace' }
);

/** One name an import binds or a re-export passes on. */
export interface Binding {
  /** Its name in the module; `default`, and `*` for the whole of it. */
  readonly name: string;
  /** The name it has here. */
  readonly as: string;
  readonly at: At;
  readonly typeOnly?: true;
}

/** One module named by a string literal, wherever it stands, in the order of the text. */
export interface Use {
  readonly specifier: string;
  readonly form: 'import' | 'export' | 'import-equals' | 'import-type' | 'dynamic' | 'require';
  /** Where the string starts, and where the statement or call starts. */
  readonly at: At;
  readonly from: At;
  /** False for what the compiler erases. */
  readonly runtime: boolean;
  /** Absent for `import 'm'`, `export * from 'm'`, `import()` and `require()`. */
  readonly names?: readonly Binding[];
  /** What a namespace import is asked for; absent when it is handed on whole. */
  readonly members?: readonly string[];
}

/** A name the file exports by a list: `export { a as b }`; `export default a` is `{name: 'a', as: 'default', whole: true}`. */
export interface Listed extends Binding { readonly whole?: true }

export interface Skeleton {
  /** Where the first token stands: the place of a finding about the whole file. */
  readonly start: At;
  /** `use client` and its like, in the order of the text. */
  readonly directives?: readonly string[];
  readonly uses: readonly Use[];
  readonly declarations: readonly Declaration[];
  readonly lists?: readonly Listed[];
  /** `export default <expression>` that is no name, function or class. */
  readonly gives?: Value;
  /** `import(\`../messages/${locale}.json\`)`: the fixed head and tail of its name. */
  readonly folders?: readonly { readonly head: string; readonly tail: string; readonly at: At; readonly from: At }[];
  /** A dependency whose name is no string: its kind in the words of the finding. */
  readonly unproven?: readonly { readonly kind: string; readonly at: At }[];
  /** `/// <reference path />`. */
  readonly references?: readonly string[];
  readonly errors?: readonly { readonly message: string; readonly at: At }[];
  /** It imports and exports nothing: what it declares is known everywhere. */
  readonly script?: true;
  /** Of a contract spec, what its code reads, wherever it stands: each name the file imports or declares with what is asked of it (`Status.open`, `Status['open']` the same, `Status[key]` as `Status`),
   *  and each string without a blank. What only declares, passes on or types is left out: imports, exports, enums, types, tables of errors. */
  readonly reads?: readonly Path[];
  readonly texts?: readonly string[];
  /** Lines of the file. */
  readonly lines: number;
}

/** Where the name of a declaration or a member stands. */
export const nameAtOf = (item: { readonly at: At; readonly nameAt?: At }): At => item.nameAt ?? item.at;

const SOURCE = /\.[cm]?[jt]sx?$/iu;
const DECLARED = /\.d(?:\.[^./]+)?\.[cm]?ts$/iu;
const TEST = /(?:\.(?:spec|test|stories)|-spec)\.[cm]?[jt]sx?$/iu;
export const isTestName = (file: string): boolean => TEST.test(file);
/** A spec of a provider's contract is judged by the fixtures it names. */
export const isContractSpec = (file: string): boolean => file.endsWith('.contract-spec.ts');
export const isSourceName = (file: string): boolean => SOURCE.test(file);
export const isDeclarationName = (file: string): boolean => DECLARED.test(file);

/** The classes of a file, the names they are declared by included. */
export const classesOf = (skeleton: Skeleton): readonly Class[] => skeleton.declarations.flatMap(item => (item.is === 'class' ? [item.class] : []));
