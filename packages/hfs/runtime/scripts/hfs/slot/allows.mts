import path from 'node:path';
import { braceVariants, globExpression } from '../../lib/glob.mjs';
import { declaredLogicOf } from './manifest-shape.mjs';
import type { Slot } from './manifest-shape.mjs';
import type { Bindings } from './slot-match.mjs';
import type { PlacedPath } from './slot-classify.mjs';
import type { Resolver, ScopeResolver } from './slots.mjs';

/** One `requires`/`allows`/`forbids` entry compiled for a slot instance. */
interface EntryMatcher {
  entry: string;
  directory: boolean;
  expression: RegExp;
}

/** What the slot that owns a file says about it. */
export interface AllowsResult {
  slot: string;
  root: string;
  relative: string;
  allowed: boolean;
  entry?: string | undefined;
  forbiddenBy?: string | undefined;
  allows: string[];
}

/**
 * What a slot's `requires`, `allows` and `forbids` entries (packages/hfs/catalog/slot) say about a file, read through the
 * resolver of scripts/hfs/slot/slots.mts. The checks that judge "this folder holds only what its slot allows"
 * (feature-shape, fe-slot-allows) and the front-end lint rules (through `hfs.allows(file)` of scripts/hfs/slot/view.mts) read it here so no check keeps a path list.
 *
 * An entry is a name relative to the slot instance root: `<var>` is the instance's bound variable when the slot binds it
 * (`<feature>`, `<capability>`) and one path segment of any text otherwise (`<action>`), `*` and `?` stay inside a segment,
 * `{a,b}` alternates, a trailing `/` names a directory and everything below it. A slot also admits, unlisted, the unit spec beside each
 * measured file it names (isMeasuredSpec): a file it declares in `logic`, or a named file of a logic role.
 */
const VAR = /<([A-Za-z][A-Za-z0-9-]*)>/g;
const SPEC = /\.spec\.ts$/;

/**
 * Whether `relative` is the unit spec `<stem>.spec.ts` of a measured file beside it that the slot names: a file the slot declares in
 * `logic`, or a `requires`/`allows` file of a logic role (ruleParams.be.logicRoles), in a slot whose coverage is required and whose tests
 * are unit-beside. The slot admits that spec without listing it, as unit-test-colocated (`be-test-topology`) accepts it.
 */
function isMeasuredSpec(resolver: Resolver, classified: PlacedPath, slot: Slot, relative: string, named: EntryMatcher[]): boolean {
  if (!SPEC.test(relative) || slot.coverage !== 'required' || slot.tests !== 'unit-beside') return false;
  const subject = relative.replace(SPEC, '.ts');
  if (declaredLogicOf(slot).includes(subject)) return true;
  const role = /\.([a-z0-9-]+)\.ts$/.exec(subject)?.[1];
  // An app resolver keeps no rule parameters of its own: a path on a side reads that side's.
  const params = classified.side ? (resolver.sides as Record<string, ScopeResolver> | undefined)?.[classified.side]?.ruleParams() : resolver.ruleParams?.();
  return (params?.logicRoles ?? []).includes(role as string) && named.some((matcher) => matcher.expression.test(subject));
}

/** A kind prefix limits a file role to one layer of a shared directory slot. */
function allowsOf(slot: Slot, kind: string | undefined): string[] {
  return (slot.allows ?? []).flatMap(entry => {
    const separator = entry.indexOf(':');
    if (separator < 0) return [entry];
    return entry.slice(0, separator) === kind ? [entry.slice(separator + 1)] : [];
  });
}

/**
 * The filename placeholders a glob cannot say: `<kebab-name>` (the lowercase word boundaries of the Fragment stylesheet prefix), `<Name>` (what
 * follows `use` in a hook file) and `<reader>` (a camelCase name that is not a hook's).
 */
const FILENAMES: Readonly<Record<string, string>> = {
  'kebab-name': '[a-z][a-z0-9]*(?:-[a-z0-9]+)*',
  Name: '[A-Z0-9][A-Za-z0-9_]*',
  reader: '(?!use[A-Z0-9])[a-z][A-Za-z0-9]*',
};

function entryExpression(variant: string): RegExp {
  const glob = globExpression(variant);
  const source = Object.entries(FILENAMES).reduce((text, [name, form]) => text.replaceAll(`<${name}>`, form), glob.source);
  return source === glob.source ? glob : new RegExp(source, 'u');
}

function matchersOf(entries: readonly string[] | undefined, bindings: Bindings): EntryMatcher[] {
  return (entries ?? []).flatMap((entry) => {
    const directory = entry.endsWith('/');
    const body = directory ? entry.slice(0, -1) : entry;
    const filled = body.replace(VAR, (whole: string, name: string) => bindings[name] ?? (Object.hasOwn(FILENAMES, name) ? whole : '*'));
    return braceVariants(filled).map((variant: string) => ({ entry, directory, expression: entryExpression(directory ? `${variant}/**` : variant) }));
  });
}

/** The path of `file` below the instance root of the slot that owns it. */
export function relativeToRoot(file: string, root: string | undefined): string {
  return root && file.startsWith(`${root}/`) ? file.slice(root.length + 1) : path.posix.basename(file);
}

/**
 * Whether the slot that owns `file` names it in `requires` or `allows` (and does not forbid it); null when no enabled slot
 * owns it. Unlike allowsFile it judges a slot that lists only `requires` too, so a folder closed by its slot (an app's
 * src/) is read from the slot and never from a check's own list.
 */
export function slotAdmitsFile(resolver: Resolver, file: string): boolean | null {
  const classified = resolver.classifyPath(file);
  if (classified.status === 'no-slot' || classified.status === 'ambiguous' || !classified.slot) return null;
  const slot = resolver.slot(classified.slot) as Slot;
  const relative = relativeToRoot(classified.path, classified.root);
  const named = matchersOf([...(slot.requires ?? []), ...allowsOf(slot, classified.kind)], classified.bindings);
  const hit = named.some(matcher => matcher.expression.test(relative)) || isMeasuredSpec(resolver, classified, slot, relative, named);
  const forbidden = matchersOf(slot.forbids, classified.bindings).some(matcher => matcher.expression.test(relative) || matcher.expression.test(`${relative}/`));
  return hit && !forbidden;
}

/**
 * {slot, root, relative, allowed, entry?, forbiddenBy?} for a repository-relative file, or null when no enabled slot owns
 * it or the slot names no `allows`. `allowed` is true when the relative path matches a `requires` or `allows` entry.
 */
export function allowsFile(resolver: Resolver, file: string): AllowsResult | null {
  const classified = resolver.classifyPath(file);
  if (classified.status === 'no-slot' || classified.status === 'ambiguous' || !classified.slot) return null;
  const slot = resolver.slot(classified.slot) as Slot;
  if (!slot?.allows?.length) return null;
  const relative = relativeToRoot(classified.path, classified.root);
  const allows = allowsOf(slot, classified.kind);
  const named = matchersOf([...(slot.requires ?? []), ...allows], classified.bindings);
  const hit = named.find(matcher => matcher.expression.test(relative));
  const spec = !hit && isMeasuredSpec(resolver, classified, slot, relative, named);
  const forbidden = matchersOf(slot.forbids, classified.bindings).find(matcher => matcher.expression.test(relative) || matcher.expression.test(`${relative}/`));
  return { slot: slot.id, root: classified.root, relative, allowed: (Boolean(hit) || spec) && !forbidden, entry: hit?.entry, forbiddenBy: forbidden?.entry, allows };
}
