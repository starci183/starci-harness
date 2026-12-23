// shape-drawn.mts - what the code of a gallery record draws with (contexts/project/gallery.md PROJECT-GALLERY-12): the components it imports from the Grammar and from the app, and the
// elements it builds by hand. A program can list them; whether each is the right one for its situation (contexts/ui/pick) is for the reviewer, who gets this list in the brief.
// `usesOf` counts what can be counted of each Grammar component drawn (how many options, the longest label, how many rows, whether it is pressed), so a pick can be compared with it
// (shape-pick.mts). It reads code, never a picture, and stores nothing: a count is there only when every step to it was read, and is left out otherwise, never guessed.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { ArrayLiteralExpression, Expression, JsxAttributes, Node, ObjectLiteralExpression, SourceFile } from 'typescript';

export interface Drawn {
  /** The names imported from `@starci/grammar`. */
  grammar: string[];
  /** The components of the app and its packages. */
  app: string[];
  /** The plain elements (`<div>`, `<button>`) the code writes itself, each with where. */
  byHand: string[];
}

const IMPORT = /import\s+(?!type\b)([^;'"]*?)\s+from\s+["']([^"']+)["']/gu;
const ELEMENT = /<([a-z][a-z0-9]*)(?=[\s>/])/gu;

function sources(file: string): string[] {
  if (/\.(?:spec|test|stories)\.tsx$/u.test(file)) return [];
  let stat: fs.Stats;
  try { stat = fs.statSync(file); } catch { return []; }
  if (!stat.isDirectory()) return file.endsWith('.tsx') ? [file] : [];
  return fs.readdirSync(file).sort().flatMap((name) => sources(path.join(file, name)));
}

/** What the files and folders `drawnBy` (relative to the repository) draw with. */
export function drawnWith(repoRoot: string, drawnBy: readonly string[]): Drawn {
  const [grammar, app, byHand] = [new Set<string>(), new Set<string>(), new Map<string, string[]>()];
  for (const file of drawnBy.flatMap((one) => sources(path.join(repoRoot, ...one.split('/'))))) {
    const code = fs.readFileSync(file, 'utf8');
    for (const [, names = '', from = ''] of code.matchAll(IMPORT)) {
      const components = names.replace(/[{}]/gu, ' ').split(',').map((name) => name.trim()).filter((name) => /^[A-Z][A-Za-z0-9]*(?:\s+as\s+\w+)?$/u.test(name) && !/^[A-Z0-9_]+$/u.test(name));
      const into = from.startsWith('@starci/grammar') ? grammar : /^(?:[.@~]|#)/u.test(from) ? app : null;
      for (const name of components) into?.add(name.split(/\s/u)[0] as string);
    }
    for (const [row, line] of code.split(/\r?\n/u).entries()) {
      if (/^\s*(?:\/\/|\*|\/\*)/u.test(line)) continue;
      // a type argument (`useState<string>`) is no element
      for (const match of line.matchAll(ELEMENT)) if (!/[\w)]/u.test(line[match.index - 1] ?? '')) byHand.set(match[1] as string, [...(byHand.get(match[1] as string) ?? []), `${path.relative(repoRoot, file).replaceAll('\\', '/')}:${String(row + 1)}`]);
    }
  }
  return { grammar: [...grammar].sort(), app: [...app].sort(), byHand: [...byHand].map(([tag, at]) => `<${tag}> ${at.slice(0, 5).join(', ')}${at.length > 5 ? `, and ${String(at.length - 5)} more` : ''}`) };
}

type Ts = typeof import('typescript');

/** One Grammar component as the code draws it, with what could be counted. */
export interface DrawnUse {
  component: string;
  /** `<file>:<line>`, relative to the repository. */
  at: string;
  /** `values` (1, or 2 for several), `options`, `label` (the longest, in characters), `named` (each option is only a name), `rows`, `pressed`, `toolbar` (it stands in a page head, a pane head or a toolbar); one that could not be counted is absent. */
  facts: Readonly<Record<string, number | string | boolean>>;
  /** Where the options were counted, when that is another place than `at`. */
  counted?: string;
  /** The names the code gives it (its value, its options, the row it stands in), to find the part it draws. */
  names: readonly string[];
}

/** The options of a component as far as the code tells them: how many, their ids and the longest label. */
interface Counted { count: number; ids: readonly string[] | null; label: number | null; /** Whether each entry is only a name; null when one was not read. */ named: boolean | null; at: string }

const SEVERAL = new Set(['CheckboxGroup', 'TagGroup']);
const ONE = new Set(['Select', 'RadioGroup', 'ComboBox', 'PickRow']);
const PRESSED = new Set(['onPress', 'onAction', 'onClick', 'href']);
/** A property of this name is in every second file: following it by name would count another list. */
const TOO_COMMON = new Set(['options', 'items', 'choices', 'values', 'list', 'rows', 'data', 'entries']);
/** What an option may hold and still be only a name; a sentence, a picture, a colour or a second figure is chosen by another row. */
const NAME_KEYS = new Set(['id', 'value', 'label', 'logo', 'isDisabled', 'disabledReason']);
const [MAX_STEPS, MAX_DEPTH, MAX_FILES] = [14, 5, 3000];

const both = (one: boolean | null, other: boolean | null): boolean | null => (one === false || other === false ? false : one === null || other === null ? null : true);

/** The compiler of the app, or the one beside this package; null when neither is installed. */
export function compilerOf(repoRoot: string): Ts | null {
  for (const from of [path.join(repoRoot, 'package.json'), path.join(repoRoot, 'fe', 'package.json'), import.meta.url]) {
    try { return createRequire(from)('typescript') as Ts; } catch { /* not installed there */ }
  }
  return null;
}

/** Reads the front end of one repository; the files it parsed are kept for the next record. */
export class DrawnReader {
  private readonly files = new Map<string, SourceFile | null>();
  private readonly near = new Map<string, readonly string[] | null>();
  private readonly words = new Map<string, unknown>();
  private packages: Map<string, string> | null = null;
  private readonly root: string;
  private readonly ts: Ts;

  constructor(repoRoot: string, ts: Ts) { this.root = repoRoot; this.ts = ts; }

  /** Every Grammar component the files and folders `drawnBy` draw, but the ones that only stand for a wait. */
  usesOf(drawnBy: readonly string[]): DrawnUse[] {
    const { ts } = this;
    const starts = drawnBy.flatMap((one) => sources(path.join(this.root, ...one.split('/'))));
    return starts.flatMap((file) => {
      const source = this.parse(file);
      if (source === null) return [];
      const grammar = new Map<string, string>();
      for (const one of source.statements) {
        if (!ts.isImportDeclaration(one) || !ts.isStringLiteral(one.moduleSpecifier) || !one.moduleSpecifier.text.startsWith('@starci/grammar')) continue;
        const named = one.importClause?.namedBindings;
        if (named !== undefined && ts.isNamedImports(named)) for (const name of named.elements) grammar.set(name.name.text, (name.propertyName ?? name.name).text);
      }
      const uses: DrawnUse[] = [];
      const walk = (node: Node): void => {
        if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && ts.isIdentifier(node.tagName)) {
          const component = grammar.get(node.tagName.text);
          const use = component === undefined ? null : this.use(component, node.attributes, file, starts);
          if (use !== null) uses.push(use);
        }
        ts.forEachChild(node, walk);
      };
      walk(source);
      return uses;
    });
  }

  private use(component: string, attributes: JsxAttributes, file: string, starts: readonly string[]): DrawnUse | null {
    const { ts } = this;
    const given = new Map<string, Expression | null>();
    let isWhole = true;
    for (const one of attributes.properties) {
      if (!ts.isJsxAttribute(one)) { isWhole = false; continue; }
      const value = one.initializer;
      given.set(one.name.getText(), value === undefined ? null : ts.isJsxExpression(value) ? value.expression ?? null : ts.isStringLiteral(value) ? value : null);
    }
    // a bare `isLoading` stands for a wait: its options are not the ones the reader gets
    if (given.has('isLoading') && given.get('isLoading') === null) return null;
    const literal = (name: string): string | null => { const value = given.get(name); return value !== undefined && value !== null && ts.isStringLiteralLike(value) ? value.text : null; };
    const facts: Record<string, number | string | boolean> = {};
    if (SEVERAL.has(component) || literal('selectionMode') === 'multiple') facts['values'] = 2;
    else if (ONE.has(component) || literal('selectionMode') === 'single') facts['values'] = 1;
    const list = given.get('options');
    const options = list === undefined || list === null ? null : this.count(list, file, starts, 0);
    if (options !== null && options.count > 0) {
      facts['options'] = options.count;
      if (options.label !== null) facts['label'] = options.label;
      if (options.named !== null) facts['named'] = options.named;
    }
    const rows = given.get('rows') ?? given.get('items');
    const counted = rows === undefined || rows === null ? null : this.count(rows, file, starts, 0);
    if (counted !== null && counted.count > 0) facts['rows'] = counted.count;
    if ([...given.keys()].some((name) => PRESSED.has(name))) facts['pressed'] = true;
    else if (isWhole) facts['pressed'] = false;
    const at = this.place(attributes, file);
    const slots: string[] = [];
    const names: string[] = [];
    for (let node: Node | undefined = attributes.parent; node !== undefined; node = node.parent) {
      if (ts.isJsxAttribute(node)) slots.push(node.name.getText());
      else if (ts.isPropertyAssignment(node)) slots.push(node.name.getText());
      else if (ts.isObjectLiteralExpression(node)) {
        const id = this.property(node, 'id');
        if (id !== null && ts.isStringLiteralLike(id)) names.push(id.text);
      }
    }
    for (const name of ['value', 'selectedKey', 'options', 'label'] as const) {
      const value = given.get(name);
      if (value === undefined || value === null) continue;
      if (ts.isPropertyAccessExpression(value)) names.push(value.name.text);
      else if (ts.isIdentifier(value)) names.push(value.text);
    }
    const appearance = literal('appearance');
    // the control of a settings row is a form of one field, however small it is drawn
    facts['toolbar'] = !slots.includes('control') && (appearance === 'compact' || appearance === 'pill' || slots.some((slot) => ['filter', 'filters', 'actions', 'toolbar', 'headerActions'].includes(slot)));
    return { component, at, facts, names, ...(options === null || options.at === at ? {} : { counted: options.at }) };
  }

  /** How many entries the list `node` holds, or null when a step to it is not told by the code (a read, a filter, a prop of a parent). */
  private count(node: Expression, file: string, starts: readonly string[], step: number): Counted | null {
    const { ts } = this;
    const go = (one: Expression): Counted | null => this.count(one, file, starts, step + 1);
    if (step > MAX_STEPS) return null;
    if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node)) return go(node.expression);
    if (ts.isArrayLiteralExpression(node)) return this.literal(node, file, starts, step);
    if (ts.isConditionalExpression(node)) {
      const [one, other] = [go(node.whenTrue), go(node.whenFalse)];
      if (one === null || other === null || one.count !== other.count) return null;
      return { ...one, ids: null, label: one.label === null || other.label === null ? null : Math.max(one.label, other.label), named: both(one.named, other.named) };
    }
    if (ts.isIdentifier(node)) return this.named(node.text, file, starts, step + 1);
    if (ts.isPropertyAccessExpression(node)) return this.held(node.name.text, starts, step + 1);
    if (!ts.isCallExpression(node)) return null;
    const { expression: called, arguments: given } = node;
    const first = given[0];
    if (ts.isIdentifier(called)) {
      if (called.text === 'useMemo' && first !== undefined) { const made = this.returned(first); return made === null ? null : go(made); }
      const found = this.declared(called.text, file, 0);
      const made = found === null ? null : this.returned(found.node);
      return made === null || found === null ? null : this.count(made, found.file, starts, step + 1);
    }
    if (!ts.isPropertyAccessExpression(called)) return null;
    if (called.name.text === 'map' && first !== undefined) {
      const from = go(called.expression);
      return from === null ? null : { ...from, ...this.mapped(first, from, file, starts) };
    }
    if (ts.isIdentifier(called.expression) && called.expression.text === 'Object' && ['keys', 'values', 'entries'].includes(called.name.text) && first !== undefined && ts.isIdentifier(first)) {
      const found = this.declared(first.text, file, 0);
      if (found === null) return null;
      const at = this.place(found.node, found.file);
      if (ts.isEnumDeclaration(found.node)) return { count: found.node.members.length, ids: null, label: null, named: null, at };
      const made = this.bare(found.node);
      if (!ts.isObjectLiteralExpression(made) || made.properties.some((one) => ts.isSpreadAssignment(one))) return null;
      return { count: made.properties.length, ids: called.name.text === 'keys' ? made.properties.map((one) => one.name?.getText().replace(/^["']|["']$/gu, '') ?? '') : null, label: null, named: null, at };
    }
    return null;
  }

  private literal(node: ArrayLiteralExpression, file: string, starts: readonly string[], step: number): Counted | null {
    const { ts } = this;
    let count = 0;
    let ids: string[] | null = [];
    let label: number | null = 0;
    let named: boolean | null = true;
    const longest = (size: number | null): void => { label = label === null || size === null ? null : Math.max(label, size); };
    for (const one of node.elements) {
      if (ts.isSpreadElement(one)) {
        const inner = this.count(one.expression, file, starts, step + 1);
        if (inner === null) return null;
        count += inner.count;
        ids = ids === null || inner.ids === null ? null : [...ids, ...inner.ids];
        longest(inner.label);
        named = both(named, inner.named);
        continue;
      }
      count += 1;
      const value = this.bare(one);
      if (ts.isStringLiteralLike(value)) { ids?.push(value.text); longest(null); continue; }
      const object = ts.isObjectLiteralExpression(value) ? value : null;
      // an entry that may be missing (`isOwner && {...}`) is not one that is there
      if (object === null && !ts.isNumericLiteral(value)) return null;
      const id = object === null ? null : this.property(object, 'id') ?? this.property(object, 'value');
      if (id !== null && ts.isStringLiteralLike(id)) ids?.push(id.text); else ids = null;
      named = both(named, object === null ? true : this.isName(object));
      const words = object === null ? null : this.property(object, 'label');
      longest(words === null ? null : this.size(words, file));
    }
    return { count, ids, label: count === 0 ? null : label, named: count === 0 ? null : named, at: this.place(node, file) };
  }

  /** What a `.map()` makes of the entries: the longest label when the callback says it in a way that can be read. */
  private mapped(made: Expression, from: Counted, file: string, starts: readonly string[]): { label: number | null; named: boolean | null } {
    const { ts } = this;
    const body = this.returned(made);
    const parameter = ts.isArrowFunction(made) ? made.parameters[0]?.name.getText() : undefined;
    const words = body !== null && ts.isObjectLiteralExpression(body) ? this.property(body, 'label') : null;
    const named = body !== null && ts.isObjectLiteralExpression(body) ? this.isName(body) : null;
    if (words === null || parameter === undefined) return { label: null, named };
    if (ts.isIdentifier(words) && words.text === parameter && from.ids !== null) return { label: Math.max(...from.ids.map((id) => id.length)), named };
    if (ts.isPropertyAccessExpression(words) && words.expression.getText() === parameter && words.name.text === 'label') return { label: from.label, named };
    if (ts.isElementAccessExpression(words) && words.argumentExpression.getText() === parameter && ts.isPropertyAccessExpression(words.expression) && from.ids !== null) return { label: this.said(words.expression.name.text, from.ids, file, starts), named };
    return { label: null, named };
  }

  /** The longest word the ids have under a name `words[id]`: in an object near the record (`{ vi: t("langVi") }`), else in the messages; null when it is not told, or told twice in two lengths. */
  private said(name: string, ids: readonly string[], file: string, starts: readonly string[]): number | null {
    const { ts } = this;
    const sizes = new Set<number | null>();
    for (const near of this.reached(starts) ?? []) {
      const source = this.parse(near);
      if (source === null || !source.text.includes(name)) continue;
      const walk = (node: Node): void => {
        if (ts.isPropertyAssignment(node) && node.name.getText() === name) {
          const words = this.bare(node.initializer);
          if (ts.isObjectLiteralExpression(words)) {
            const each = ids.map((id) => { const one = this.property(words, id); return one === null ? null : this.size(one, near); });
            sizes.add(each.some((size) => size === null) ? null : Math.max(...each.map(Number)));
          }
        }
        ts.forEachChild(node, walk);
      };
      walk(source);
    }
    if (sizes.size === 0) {
      const walk = (value: unknown, key: string): void => {
        if (typeof value !== 'object' || value === null) return;
        const map = value as Record<string, unknown>;
        const words = ids.map((id) => map[id]);
        if (key === name && words.every((one): one is string => typeof one === 'string')) sizes.add(Math.max(...words.map((one) => one.length)));
        for (const [inner, one] of Object.entries(map)) walk(one, inner);
      };
      walk(this.messages(file), '');
    }
    return sizes.size === 1 ? [...sizes][0] as number | null : null;
  }

  /** How long a label is: a literal, or `t("key")` as the app's Vietnamese messages say it; null for a sentence with a value in it, and for a key that says two things. */
  private size(words: Expression, file: string): number | null {
    const { ts } = this;
    if (ts.isStringLiteralLike(words)) return words.text.length;
    const [key] = ts.isCallExpression(words) ? words.arguments : [];
    if (!ts.isCallExpression(words) || !ts.isIdentifier(words.expression) || key === undefined || !ts.isStringLiteralLike(key)) return null;
    const maker = this.parse(file) === null ? null : this.declared(words.expression.text, file, MAX_DEPTH)?.node;
    const asked = maker !== null && maker !== undefined && ts.isCallExpression(maker) && maker.expression.getText() === 'useTranslations' ? maker.arguments[0] : undefined;
    const space = asked !== undefined && ts.isStringLiteralLike(asked) ? `.${asked.text}` : null;
    const found = new Set<string>();
    const walk = (value: unknown, at: string): void => {
      if (typeof value === 'string') { if (space === null ? at.endsWith(`.${key.text}`) : at === `${space}.${key.text}`) found.add(value); return; }
      if (typeof value === 'object' && value !== null) for (const [inner, one] of Object.entries(value)) walk(one, `${at}.${inner}`);
    };
    walk(this.messages(file), '');
    const [said, ...others] = found;
    return said === undefined || others.length > 0 || said.includes('{') ? null : said.length;
  }

  /** The Vietnamese messages of the app `file` belongs to. */
  private messages(file: string): unknown {
    const at = file.replaceAll('\\', '/').lastIndexOf('/src/');
    if (at === -1) return null;
    const messages = path.join(file.slice(0, at), 'src', 'modules', 'i18n', 'messages', 'vi.json');
    if (!this.words.has(messages)) {
      let read: unknown = null;
      try { read = JSON.parse(fs.readFileSync(messages, 'utf8')); } catch { /* an app with no messages there */ }
      this.words.set(messages, read);
    }
    return this.words.get(messages);
  }

  /** The list a name of `file` stands for. */
  private named(name: string, file: string, starts: readonly string[], step: number): Counted | null {
    const { ts } = this;
    const found = this.declared(name, file, 0);
    if (found !== null) return ts.isExpression(found.node) ? this.count(found.node, found.file, starts, step) : null;
    // `const { toolOptions } = props`: the name of a property someone else fills
    const source = this.parse(file);
    let key: string | null = null;
    const walk = (node: Node): void => {
      if (ts.isBindingElement(node) && node.name.getText() === name && ts.isObjectBindingPattern(node.parent)) key = (node.propertyName ?? node.name).getText();
      ts.forEachChild(node, walk);
    };
    if (source !== null) walk(source);
    return key === null ? null : this.held(key, starts, step);
  }

  /** The list every object near the record gives the property `name`: they must all be countable and agree. */
  private held(name: string, starts: readonly string[], step: number): Counted | null {
    const { ts } = this;
    if (TOO_COMMON.has(name) || step > MAX_STEPS) return null;
    const files = this.reached(starts);
    if (files === null) return null;
    const found: Counted[] = [];
    for (const file of files) {
      const source = this.parse(file);
      if (source === null || !source.text.includes(name)) continue;
      const values: Expression[] = [];
      const walk = (node: Node): void => {
        if (ts.isPropertyAssignment(node) && node.name.getText() === name) values.push(node.initializer);
        else if (ts.isShorthandPropertyAssignment(node) && node.name.text === name) values.push(node.name);
        ts.forEachChild(node, walk);
      };
      walk(source);
      for (const value of values) {
        // handed on under its own name: the list itself is made elsewhere
        if (ts.isPropertyAccessExpression(value) && value.name.text === name) continue;
        const one = this.count(value, file, starts, step + 1);
        if (one === null || (found[0] !== undefined && found[0].count !== one.count)) return null;
        found.push(one);
      }
    }
    const [first] = found;
    if (first === undefined) return null;
    const labels = found.map((one) => one.label);
    return { ...first, ids: found.length === 1 ? first.ids : null, label: labels.some((label) => label === null) ? null : Math.max(...labels.map(Number)), named: found.map((one) => one.named).reduce(both) };
  }

  /** The value or declaration a top-level or local `const`, function or enum of `file` gives `name`, through its imports. */
  private declared(name: string, file: string, depth: number): { node: Expression | import('typescript').EnumDeclaration; file: string } | null {
    const { ts } = this;
    const source = this.parse(file);
    if (source === null || depth > MAX_DEPTH) return null;
    const own: (Expression | import('typescript').EnumDeclaration)[] = [];
    const walk = (node: Node): void => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name && node.initializer !== undefined) own.push(node.initializer);
      else if (ts.isEnumDeclaration(node) && node.name.text === name) own.push(node);
      ts.forEachChild(node, walk);
    };
    walk(source);
    if (own.length > 0) return own.length === 1 ? { node: own[0] as Expression, file } : null;
    for (const one of source.statements) {
      if (ts.isImportDeclaration(one) && ts.isStringLiteral(one.moduleSpecifier)) {
        const named = one.importClause?.namedBindings;
        const match = named !== undefined && ts.isNamedImports(named) ? named.elements.find((each) => each.name.text === name) : undefined;
        if (match === undefined) continue;
        const target = this.module(one.moduleSpecifier.text, file);
        return target === null ? null : this.declared((match.propertyName ?? match.name).text, target, depth + 1);
      }
      if (ts.isExportDeclaration(one) && one.moduleSpecifier !== undefined && ts.isStringLiteral(one.moduleSpecifier)) {
        const listed = one.exportClause;
        const match = listed !== undefined && ts.isNamedExports(listed) ? listed.elements.find((each) => each.name.text === name) : undefined;
        if (listed !== undefined && match === undefined) continue;
        const target = this.module(one.moduleSpecifier.text, file);
        const found = target === null ? null : this.declared(match === undefined ? name : (match.propertyName ?? match.name).text, target, depth + 1);
        if (found !== null) return found;
      }
    }
    return null;
  }

  /** The files the record's code reaches through its imports; null when there are too many to say so. */
  private reached(starts: readonly string[]): readonly string[] | null {
    const { ts } = this;
    const key = starts.join('|');
    const known = this.near.get(key);
    if (known !== undefined) return known;
    const seen = new Set(starts);
    let edge = [...starts];
    for (let depth = 0; depth < MAX_DEPTH && edge.length > 0 && seen.size <= MAX_FILES; depth += 1) {
      const next: string[] = [];
      for (const file of edge) {
        for (const one of this.parse(file)?.statements ?? []) {
          if (!(ts.isImportDeclaration(one) || ts.isExportDeclaration(one)) || one.moduleSpecifier === undefined || !ts.isStringLiteral(one.moduleSpecifier)) continue;
          if (ts.isImportDeclaration(one) ? one.importClause?.isTypeOnly === true : one.isTypeOnly) continue;
          const target = this.module(one.moduleSpecifier.text, file);
          if (target !== null && !seen.has(target)) { seen.add(target); next.push(target); }
        }
      }
      edge = next;
    }
    const answer = seen.size > MAX_FILES ? null : [...seen];
    this.near.set(key, answer);
    return answer;
  }

  /** The file an import of the app or of one of its packages names; null for any other. */
  private module(name: string, from: string): string | null {
    let base: string;
    if (name.startsWith('.')) base = path.resolve(path.dirname(from), name);
    else if (name.startsWith('@/')) {
      const at = from.replaceAll('\\', '/').lastIndexOf('/src/');
      if (at === -1) return null;
      base = path.join(from.slice(0, at), 'src', name.slice(2));
    } else {
      const folder = this.ownPackages().get(name);
      if (folder === undefined) return null;
      base = path.join(folder, 'src');
    }
    base = base.replace(/\.[jt]sx?$/u, '');
    for (const file of [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) if (fs.existsSync(file)) return file;
    return null;
  }

  private ownPackages(): Map<string, string> {
    if (this.packages !== null) return this.packages;
    this.packages = new Map();
    for (const parent of ['fe/packages', 'packages']) {
      const dir = path.join(this.root, ...parent.split('/'));
      let names: string[] = [];
      try { names = fs.readdirSync(dir); } catch { /* the app has no such folder */ }
      for (const one of names) {
        try { this.packages.set((JSON.parse(fs.readFileSync(path.join(dir, one, 'package.json'), 'utf8')) as { name: string }).name, path.join(dir, one)); } catch { /* no package */ }
      }
    }
    return this.packages;
  }

  /** What a function gives back when it is one expression or one `return`. */
  private returned(node: Node): Expression | null {
    const { ts } = this;
    if (!ts.isArrowFunction(node)) return null;
    if (!ts.isBlock(node.body)) return this.bare(node.body);
    const [only, ...more] = node.body.statements;
    return more.length === 0 && only !== undefined && ts.isReturnStatement(only) && only.expression !== undefined ? this.bare(only.expression) : null;
  }

  private bare<T extends Node>(node: T): Expression {
    const { ts } = this;
    let one = node as unknown as Expression;
    while (ts.isAsExpression(one) || ts.isSatisfiesExpression(one) || ts.isParenthesizedExpression(one)) one = one.expression;
    return one;
  }

  /** Whether an option is only a name; null when it takes in keys that are not written here. */
  private isName(node: ObjectLiteralExpression): boolean | null {
    const { ts } = this;
    if (node.properties.some((one) => !ts.isSpreadAssignment(one) && !NAME_KEYS.has(one.name.getText()))) return false;
    return node.properties.some((one) => ts.isSpreadAssignment(one)) ? null : true;
  }

  private property(node: ObjectLiteralExpression, name: string): Expression | null {
    const { ts } = this;
    for (const one of node.properties) if (ts.isPropertyAssignment(one) && one.name.getText() === name) return this.bare(one.initializer);
    return null;
  }

  private place(node: Node, file: string): string {
    const source = node.getSourceFile();
    return `${path.relative(this.root, file).replaceAll('\\', '/')}:${String(source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1)}`;
  }

  private parse(file: string): SourceFile | null {
    const known = this.files.get(file);
    if (known !== undefined) return known;
    const { ts } = this;
    let source: SourceFile | null = null;
    try { source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS); } catch { /* gone, or a folder */ }
    this.files.set(file, source);
    return source;
  }
}
