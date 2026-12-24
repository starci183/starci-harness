// grammar-vendor-parity.mjs - GRAMMAR_VENDOR_PARITY: a Grammar component that wraps HeroUI keeps HeroUI's anatomy and defaults.
//
// Grammar is a wrapper of HeroUI. The vendor reference (knowledge/vendor/heroui/<dir>.yaml, measured from the installed @heroui packages by
// scripts/work/ui/vendor-heroui.mjs) states what HeroUI draws; the wrapper manifest (knowledge/vendor/heroui/wrappers.yaml) states what each
// Grammar file wraps, which parts it hands to its caller (`delegates`) and which vendor slots it restyles on purpose (`overrides`, empty by
// default, pinned by digest). This library is pure: the caller hands the parsed
// reference, the parsed manifest, the Grammar sources and stylesheets.
//
// Two layers. The UNIVERSAL layer binds every Grammar built on HeroUI: use the HeroUI component for each role (no hand-rolled menu, list
// box, dialog or switch: `role`), keep its anatomy and parts (`anatomy`, `undeclared`). The PER-GRAMMAR layer is what a Grammar declares in the
// source DNA (`paths`, `vendor: {name: heroui, parity}`, `arrangement`, never inferred from its CSS): `strict` keeps HeroUI's default CSS and
// arrangement (`slot`, `style`, `default`, `stale`; the pinned overrides are the only deviations), `custom` may re-skin and re-arrange
// (tokens, radius, padding, colour, where the indicator sits, separators, icon size) and is judged by the universal layer only.
// Grammar StarCi is strict.
//
// A finding is red when
//   anatomy    a wrapper renders a part the vendor does not have, omits a part the vendor requires or a slot its row claims,
//              or omits the vendor's embedded divider (`Separator`) while it renders a `Section`;
//   undeclared a Grammar file wraps a HeroUI component its manifest row does not declare (or the row names a file that is gone);
//   slot       Grammar CSS targets a vendor class or `data-slot` no override declares;
//   style      Grammar CSS restyles a paint family (padding, radius, colour, size, ...) of any wrapped vendor part
//              through a class or `data-grammar-*` stamp that wrapper puts on that part, and no override declares it (accessibility
//              media - forced colors, the touch target floor - is not judged);
//   default    a wrapper passes a vendor part a prop value other than the vendor default (the dot indicator in place of the check);
//   role       a Grammar file hand-rolls an ARIA role HeroUI already has a component for (unless a pinned `role` override declares it);
//   grammar    a Grammar file belongs to no declared Grammar, or a declaration is malformed;
//   stale      an override nothing needs any more.
// Arrangement choices (including glyph size) live in the family's DNA and never authorize vendor paint overrides.
// Custom family skins keep the universal component/anatomy/role contract; strict families also keep vendor paint defaults.
import { createHash } from 'node:crypto';
import { cssRules, propertyFamily, repaintFamilies, selectorAttributes, selectorClasses, subjectCompound, utilityFamilies } from './css-rules.mjs';
import { byCodeUnit } from './list.mjs';
import { classTokens, heroTags, importAliases, roleFindings, stringLiterals } from './grammar-vendor-parity-jsx.mjs';
import type { HeroTag } from './grammar-vendor-parity-jsx.mjs';

/** A vendor part's class or `data-grammar-*` stamp on a wrapper: which part it sits on, its own classes, and the file/family that stamps it. */
interface Stamp { name: string; part: string; dir: string; file: string; family: string; classes: ReadonlySet<string> }
export { heroTags, importAliases } from './grammar-vendor-parity-jsx.mjs';

export const CODE = 'GRAMMAR_VENDOR_PARITY';
export const WRAPPERS_SCHEMA = 'starci/vendor-wrappers';

/** Which measured roles name component contracts: ARIA widgets/windows or an exact public structural role API. */
export function classifyRoleContracts({ carriers, publicApis, ariaRoles }: {
  carriers: Iterable<readonly [string, string[]]>;
  publicApis: readonly string[];
  ariaRoles: ReadonlyMap<string, { superClass: readonly (readonly string[])[] }>;
}): Record<string, { componentRole: boolean; contracts: string[]; publicApi?: string }> {
  const apis = new Map(publicApis.filter((name) => ariaRoles.has(name.toLowerCase())).map((name): [string, string] => [name.toLowerCase(), name]));
  const all = new Map<string, string[]>(carriers);
  for (const [role] of apis) if (!all.has(role)) all.set(role, []);
  return Object.fromEntries([...all].sort(([a], [b]) => byCodeUnit(a, b)).map(([role, contracts]) => {
    const definition = ariaRoles.get(role);
    const componentRole = definition?.superClass.some((chain) => chain.some((category) => ['widget', 'window', 'composite'].includes(category))) || apis.has(role);
    return [role, { componentRole: Boolean(componentRole), contracts: [...new Set(contracts)].sort(byCodeUnit), ...(apis.has(role) ? { publicApi: apis.get(role) as string } : {}) }] as const;
  }));
}

/** The sha256 of a pinned file's text, line endings normalised. */
export const manifestDigest = (text?: unknown): string => createHash('sha256').update(String(text ?? '').replaceAll('\r\n', '\n')).digest('hex');

// reason: the vendor references, the wrapper manifest and the Grammar DNA declarations are YAML parsed from disk; this judge validates their shapes as it reads them.
type Doc = any;
/** One GRAMMAR_VENDOR_PARITY finding. */
export interface ParityFinding { code: string; rule: string; file: string; line: number; message: string }
/** A style finding carries the context of the repaint. */
export type StyleFinding = ParityFinding & { selector: string; part: string; property: string; wrapperRow: string; family: string; grammarValue: unknown; vendorDefault: unknown };
type Allowed = (kind: string, target: string) => boolean;
interface SourceText { file: string; text: string }

const finding = (rule: string, file: string, line: number, message: string): ParityFinding => ({ code: CODE, rule, file, line, message: `${rule}: ${message}` });

// ---------------------------------------------------------------------------
// The judgment.
// ---------------------------------------------------------------------------

/** Accessibility adaptations of the user's input or display (forced colours, contrast, the touch target floor) are not restyles of the vendor look. */
const ACCESSIBILITY_MEDIA = /forced-colors|prefers-contrast|pointer:\s*coarse/;
/** Cascade-lock layers that freeze HeroUI's own measured defaults against Tailwind `!important` utilities. */
const LOCK_LAYER = /^@layer\s+starci-grammar-lock(?:-|$)/;
const IMPORTANT_SUFFIX = /\s*!important\s*$/i;
const VAR_TOKEN_RE = /var\(\s*(--[a-z0-9-]+)\b/gi;
/** Neutral no-op resets that preserve an absent vendor default when `vendorVal` has no measured rule for that family. */
const NEUTRAL_LOCK_VALUES = new Set([
  'background-color:transparent',
  'border-color:transparent',
  'border-radius:0',
  'box-shadow:none',
  'outline:none',
]);
const OVERRIDE_KINDS = ['slot', 'style', 'default', 'role'];
const PARITY_MODES = ['strict', 'custom'];
const overrideKey = (kind: string, target: string): string => `${kind}:${target}`;

/**
 * The declared overrides as a ledger: `allowed(kind, target)` answers and remembers the use, so an override nothing needs is found stale.
 * Arrangement belongs in DNA, so it cannot grant permission through the override ledger.
 */
function declaredOverrides(wrappers: readonly Doc[]): { allowed: Allowed; stale: () => ParityFinding[]; problems: ParityFinding[] } {
  const declared = new Map<string, string>();
  const used = new Set<string>();
  const problems: ParityFinding[] = [];
  for (const row of wrappers) {
    for (const entry of row.overrides ?? []) {
      if (OVERRIDE_KINDS.includes(entry?.kind) && entry.target && entry.reason) declared.set(overrideKey(entry.kind, entry.target), row.file);
      else problems.push(finding('override', row.file, 0, `an override names its kind (${OVERRIDE_KINDS.join(', ')}), its target and its reason`));
    }
  }
  const allowed: Allowed = (kind, target) => {
    const key = overrideKey(kind, target);
    used.add(key);
    return declared.has(key);
  };
  const stale = (): ParityFinding[] => [...declared]
    .filter(([key]) => !used.has(key))
    .map(([key, file]) => finding('stale', file, 0, `the override ${key} is declared but nothing needs it: remove it`));
  return { allowed, stale, problems };
}

/** The Grammar a file belongs to (the longest declared path prefix), or undefined. */
const grammarOf = (file: string, grammars: readonly Doc[]): Doc | undefined => grammars
  .flatMap((grammar) => (Array.isArray(grammar.paths) ? grammar.paths : []).filter((prefix: unknown): prefix is string => typeof prefix === 'string' && file.startsWith(prefix)).map((prefix: string) => ({ grammar, length: prefix.length })))
  .sort((a, b) => b.length - a.length)[0]?.grammar;

/** The malformed Grammar declarations and the files that belong to no declared Grammar. */
function grammarFindings(grammars: readonly Doc[], files: readonly string[]): ParityFinding[] {
  const validValue = (value: Doc): boolean => typeof value === 'string' ? value.length > 0 : value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length > 0 && Object.values(value).every(validValue);
  const validPaths = (paths: Doc): boolean => Array.isArray(paths) && paths.length > 0 && paths.every((prefix) => typeof prefix === 'string' && /^(?:[\w-]+\/)+$/.test(prefix));
  const found = grammars
    .filter((grammar) => !grammar.id || !validPaths(grammar.paths) || grammar.vendor?.name !== 'heroui' || !PARITY_MODES.includes(grammar.vendor?.parity) || !['indicatorSide', 'separators', 'iconSize', 'density'].every((key) => validValue(grammar.arrangement?.[key])) || grammar.declarationError)
    .map((grammar) => {
      const error = grammar.declarationError ? ': ' + grammar.declarationError : '';
      return finding('grammar', grammar.dnaFile ?? 'packages/grammar/src', 0, `the Grammar ${grammar.id ?? '?'} declares an id, its paths, vendor: {name: heroui, parity: ${PARITY_MODES.join(' | ')}} and arrangement: {indicatorSide, separators, iconSize, density} in its DNA${error}`);
    });
  return [...found, ...files.filter((file) => grammarOf(file, grammars) === undefined).map((file) => finding('grammar', file, 0, 'belongs to no declared Grammar: declare its owned paths, vendor parity and arrangement in its DNA'))];
}

/** The compound part that supplies a claimed vendor slot, including nested slots supplied by a structural ancestor. */
function ownerOfSlot(reference: Doc, target: string): string | undefined {
  const parts = Object.entries<Doc>(reference.parts);
  if (!target.startsWith('.')) return parts.find(([, part]) => part.dataSlot === target)?.[0];
  const cls = target.slice(1);
  const slots = Object.entries(reference.anatomy.slots ?? {}).flatMap(([key, classes]) => {
    const part = parts.map(([name]) => name).filter((name) => key.toLowerCase().endsWith(name.toLowerCase())).sort((a, b) => b.length - a.length)[0];
    return part ? String(classes).split(/\s+/).map((name) => ({ cls: name, part })) : [];
  });
  // A List implementation may mention all its container's internal classes. The
  // named compound ancestor (ListContainer) still has to be mounted to emit them.
  const ancestor = slots.filter((slot) => cls === slot.cls || cls.startsWith(`${slot.cls}__`)).sort((a, b) => b.cls.length - a.cls.length)[0];
  return ancestor?.part ?? parts.find(([, part]) => part.classes?.includes(cls))?.[0];
}

/** Slots claimed by the wrapper row need their vendor compound part, even when that part is optional in the vendor API. */
function missingSlotFindings({ file, name, reference, row, rendered, delegates }: { file: string; name: string; reference: Doc; row: Doc; rendered: ReadonlySet<string>; delegates: ReadonlySet<string> }): ParityFinding[] {
  return ((row.overrides ?? []) as Doc[]).filter((entry) => entry?.kind === 'slot' && typeof entry.target === 'string').flatMap((entry) => {
    const part = ownerOfSlot(reference, entry.target);
    return part && !rendered.has(part) && !delegates.has(part)
      ? [finding('anatomy', file, 1, `omits vendor slot ${entry.target} declared by its wrapper row: render ${name}.${part}, which supplies it (or delegate that part when the caller supplies it)`)]
      : [];
  });
}

/** The part findings of one wrapped component: unknown parts, required parts or claimed slots left out, and section dividers. */
function anatomyFindings({ file, name, reference, mine, row, tags, aliases }: { file: string; name: string; reference: Doc; mine: readonly HeroTag[]; row: Doc; tags: readonly HeroTag[]; aliases: ReadonlyMap<string, string> }): ParityFinding[] {
  const found: ParityFinding[] = [];
  for (const tag of mine) {
    if (tag.part !== 'Root' && !reference.anatomy.parts.includes(tag.part)) {
      found.push(finding('anatomy', file, tag.line, `<${tag.alias}.${tag.part}> is not a part of HeroUI ${name} (parts: ${reference.anatomy.parts.join(', ') || 'none'})`));
    }
  }
  const delegates = new Set<string>(row.delegates?.[name] ?? []);
  const rendered = new Set(mine.map((tag) => tag.part));
  for (const part of reference.anatomy.required.filter((candidate: string) => !rendered.has(candidate) && !delegates.has(candidate))) {
    found.push(finding('anatomy', file, 1, `omits ${name}.${part}, which HeroUI ${name} requires (render it, or declare it under delegates when the caller supplies it)`));
  }
  found.push(...missingSlotFindings({ file, name, reference, row, rendered, delegates }));
  if (!rendered.has('Section')) return found;
  for (const embed of reference.anatomy.embeds.filter((entry: Doc) => entry.slot === 'separator')) {
    const separatorAliases = new Set([...aliases].filter(([, exported]) => exported === embed.component).map(([local]) => local));
    if (!tags.some((tag) => separatorAliases.has(tag.alias))) {
      found.push(finding('anatomy', file, 1, `renders ${name}.Section without HeroUI's ${embed.component} between sections (HeroUI styles its separator inside the menu)`));
    }
  }
  return found;
}

/** The default findings: a prop of a part given a value of its closed set other than the vendor default. */
function defaultFindings({ file, name, reference, mine, allowed }: { file: string; name: string; reference: Doc; mine: readonly HeroTag[]; allowed: Allowed }): ParityFinding[] {
  const found: ParityFinding[] = [];
  for (const tag of mine) {
    const part = reference.parts[tag.part];
    for (const attr of part ? tag.attrs : []) {
      const closedSet = part.values?.[attr.name];
      const fallback = part.defaults?.[attr.name];
      if (!closedSet || fallback === undefined) continue;
      const odd = stringLiterals(attr.raw).filter((value) => closedSet.includes(value) && value !== fallback);
      const target = [name, tag.part, attr.name].join('.');
      if (odd.length && !allowed('default', target)) {
        found.push(finding('default', file, tag.line, `${name}.${tag.part} ${attr.name}=${odd.map((value) => JSON.stringify(value)).join('|')} replaces the vendor default "${fallback}" (override target default:${target})`));
      }
    }
  }
  return found;
}

function wrapperFindings({ file, text, row, references, byName, allowed, strict }: { file: string; text: string; row: Doc; references: Record<string, Doc>; byName: ReadonlyMap<string, string>; allowed: Allowed; strict: boolean }): ParityFinding[] {
  const aliases = importAliases(text);
  const components = [...new Set([...aliases.values()].filter((name) => byName.has(name)))].sort(byCodeUnit);
  if (!row) return components.length ? [finding('undeclared', file, 1, `wraps ${components.join(', ')} but the wrapper manifest has no row for it`)] : [];
  const found: ParityFinding[] = [];
  const declared = [...(row.wraps ?? [])].sort(byCodeUnit);
  if (components.join(',') !== declared.join(',')) found.push(finding('undeclared', file, 1, `wraps ${components.join(', ') || 'nothing'} but its manifest row declares ${declared.join(', ') || 'nothing'}`));
  const tags = heroTags(text, [...aliases.keys()]);
  for (const name of components) {
    const reference = references[byName.get(name) as string];
    const locals = new Set([...aliases].filter(([, exported]) => exported === name).map(([local]) => local));
    const mine = tags.filter((tag) => locals.has(tag.alias));
    found.push(...anatomyFindings({ file, name, reference, mine, row, tags, aliases }), ...(strict ? defaultFindings({ file, name, reference, mine, allowed }) : []));
  }
  return found;
}

/** The stamps (class tokens and `data-grammar-*` names) each wrapped vendor part carries: stamp -> [{name, part, dir, file}]. */
function stampsOf(sources: readonly SourceText[], rows: ReadonlyMap<string, Doc>, byName: ReadonlyMap<string, string>, references: Record<string, Doc>, grammarFor: (file: string) => Doc): Map<string, Stamp[]> {
  const stamps = new Map<string, Stamp[]>();
  const add = (key: string, entry: Stamp): Map<string, Stamp[]> => stamps.set(key, [...(stamps.get(key) ?? []), entry]);
  for (const { file, text } of sources.filter((source) => rows.has(source.file) && grammarFor(source.file)?.vendor?.parity === 'strict')) {
    const aliases = importAliases(text);
    for (const tag of heroTags(text, [...aliases.keys()])) {
      const name = aliases.get(tag.alias) as string;
      const dir = byName.get(name);
      if (dir === undefined || !references[dir].parts[tag.part]) continue;
      const tokens = classTokens(text, tag.attrs);
      const entry: Stamp = { name, part: tag.part, dir, file, family: grammarFor(file).id, classes: new Set(tokens) };
      tokens.forEach((token) => add(`.${token}`, entry));
      tag.attrs.filter((attr) => attr.name.startsWith('data-grammar-')).forEach((attr) => add(`[${attr.name}]`, entry));
    }
  }
  return stamps;
}

/** The vendor classes and data-slots Grammar CSS targets, as slot findings. */
function slotFindings({ file, selector, vendor, allowed }: { file: string; selector: string; vendor: { classes: ReadonlySet<string>; slots: ReadonlySet<string | null> }; allowed: Allowed }): ParityFinding[] {
  const found: ParityFinding[] = [];
  for (const cls of selectorClasses(selector).filter((candidate) => vendor.classes.has(candidate) && !allowed('slot', `.${candidate}`))) {
    found.push(finding('slot', file, 0, `${selector} targets the vendor class .${cls} (override target slot:.${cls})`));
  }
  for (const attribute of selectorAttributes(selector)) {
    if (attribute.name === 'data-slot' && vendor.slots.has(attribute.value) && !allowed('slot', attribute.value as string)) {
      found.push(finding('slot', file, 0, `${selector} targets the vendor data-slot "${attribute.value}" (override target slot:${attribute.value})`));
    }
  }
  return found;
}

/** The declarations and utilities that set one paint family, with their at-rule context intact. */
function familyValue(rule: Doc, family: string): { apply: string[]; declarations: { property: string; value: string }[]; wraps: string[] } {
  return {
    apply: (rule.apply ?? []).filter((utility: string) => utilityFamilies(utility).includes(family)),
    declarations: (rule.declarations ?? []).map((entry: string | { property: string; value: string }) => {
      if (typeof entry !== 'string') return entry;
      const colon = entry.indexOf(':');
      return { property: entry.slice(0, colon).trim(), value: entry.slice(colon + 1).trim() };
    }).filter((entry: { property: string }) => propertyFamily(entry.property) === family),
    wraps: rule.wraps ?? [],
  };
}

/** Measured vendor rules for this part and paint family; preserve state/variant selectors instead of guessing a cascade. */
function vendorDefaults(reference: Doc, part: string, family: string): Doc[] {
  const declared = reference.parts[part];
  const owns = (selector: string): boolean => {
    const subject = subjectCompound(selector);
    return selectorClasses(subject).some((cls) => declared.classes?.includes(cls)) || selectorAttributes(subject).some((attribute) => attribute.name === 'data-slot' && attribute.value === declared.dataSlot);
  };
  return (reference.css.rules ?? []).flatMap((rule: Doc) => {
    const selectors = rule.selectors.filter(owns);
    const value = familyValue(rule, family);
    return selectors.length && (value.apply.length || value.declarations.length) ? [{ file: rule.file, selectors, ...value }] : [];
  });
}

/** Collect custom-property definitions (`--token: value`) from Grammar stylesheets so alias tokens (e.g. `--grammar-*`) resolve to their underlying vendor tokens without allowlists. */
function customPropertyDefs(styles: readonly SourceText[]): Map<string, string[]> {
  const defs = new Map<string, string[]>();
  for (const { text } of styles) {
    for (const rule of cssRules(text)) {
      for (const entry of rule.declarations ?? []) {
        const property = entry.property.trim().toLowerCase();
        if (!property.startsWith('--')) continue;
        const value = entry.value.replace(IMPORTANT_SUFFIX, '').trim().replaceAll(/\s+/g, ' ');
        if (!value) continue;
        const list = defs.get(property) ?? [];
        if (!list.includes(value)) list.push(value);
        defs.set(property, list);
      }
    }
  }
  return defs;
}

/** Resolve a custom property (following `var(--other)` chains) to the set of concrete vendor tokens or exact values it aliases. */
function tokenMatchesVendor(
  token: string,
  property: string,
  tokens: ReadonlySet<string>,
  exactValues: ReadonlySet<string>,
  defs: ReadonlyMap<string, readonly string[]>,
  seen: ReadonlySet<string> = new Set(),
): boolean {
  const key = token.toLowerCase();
  if (tokens.has(key)) return true;
  if (seen.has(key)) return false;
  const targets = defs.get(key);
  if (!targets || targets.length === 0) return false;
  const nextSeen = new Set(seen);
  nextSeen.add(key);
  return targets.some((raw) => {
    if (exactValues.has(`${property}:${raw}`)) return true;
    const refs = [...raw.matchAll(VAR_TOKEN_RE)].map((match) => match[1]!.toLowerCase());
    return refs.length > 0 && refs.every((ref) => tokenMatchesVendor(ref, property, tokens, exactValues, defs, nextSeen));
  });
}

/** Extract CSS custom property names and exact normalized values referenced by measured vendor declarations and `@apply` utilities. */
function vendorMirrorTokens(vendorVal: readonly Doc[]): { tokens: Set<string>; exactValues: Set<string> } {
  const tokens = new Set<string>();
  const exactValues = new Set<string>();
  for (const entry of vendorVal) {
    for (const decl of entry.declarations ?? []) {
      const normalized = String(decl.value ?? '').trim().replaceAll(/\s+/g, ' ');
      if (normalized) exactValues.add(`${decl.property}:${normalized}`);
      for (const match of normalized.matchAll(VAR_TOKEN_RE)) tokens.add(match[1]!.toLowerCase());
    }
    for (const rawUtil of entry.apply ?? []) {
      const util = String(rawUtil).split(':').at(-1) ?? '';
      if (util === 'outline-none') exactValues.add('outline:none');
      else if (util === 'bg-transparent') exactValues.add('background-color:transparent');
      else if (util === 'border-transparent') exactValues.add('border-color:transparent');
      else if (util === 'shadow-none') exactValues.add('box-shadow:none');
      else if (util === 'rounded-none') exactValues.add('border-radius:0');
      else if (util === 'bg-field') tokens.add('--field-background');
      else if (util.startsWith('bg-')) tokens.add(`--${util.slice(3)}`);
      else if (util.startsWith('border-')) tokens.add(`--${util.slice(7)}`);
      else if (util.startsWith('rounded-')) tokens.add(`--radius-${util.slice(8)}`);
      else if (util.startsWith('shadow-')) {
        const stem = util.slice(7);
        tokens.add(`--${stem}-shadow`);
        tokens.add(`--shadow-${stem}`);
      } else if (/^text-(?:xs|sm|base|lg|xl|[2-9]xl)$/.test(util)) {
        tokens.add(`--text-${util.slice(5)}`);
      } else if (util.startsWith('text-')) {
        tokens.add(`--${util.slice(5)}`);
      }
    }
  }
  return { tokens, exactValues };
}

/**
 * True iff every declaration in `grammarVal` is an `!important` cascade lock whose stripped value
 * mathematically mirrors the vendor's measured default in `vendorVal` (zero allowlists), resolving
 * Grammar custom-property aliases (e.g. `--grammar-*`) against the passed stylesheets.
 */
function isVendorMirrorLock(
  grammarVal: { apply: string[]; declarations: { property: string; value: string }[]; wraps: string[] },
  vendorVal: readonly Doc[],
  propDefs: ReadonlyMap<string, readonly string[]>,
): boolean {
  if (grammarVal.apply.length > 0 || grammarVal.declarations.length === 0) return false;
  if (vendorVal.length === 0) {
    return grammarVal.declarations.every(({ property, value }) => {
      if (!IMPORTANT_SUFFIX.test(value)) return false;
      const clean = value.replace(IMPORTANT_SUFFIX, '').trim().replaceAll(/\s+/g, ' ');
      return NEUTRAL_LOCK_VALUES.has(`${property}:${clean}`);
    });
  }
  const { tokens, exactValues } = vendorMirrorTokens(vendorVal);
  return grammarVal.declarations.every(({ property, value }) => {
    if (!IMPORTANT_SUFFIX.test(value)) return false;
    const clean = value.replace(IMPORTANT_SUFFIX, '').trim().replaceAll(/\s+/g, ' ');
    if (exactValues.has(`${property}:${clean}`)) return true;
    const refs = [...clean.matchAll(VAR_TOKEN_RE)].map((match) => match[1]!.toLowerCase());
    if (refs.length === 0) return false;
    return refs.every((token) => tokenMatchesVendor(token, property, tokens, exactValues, propDefs));
  });
}

/** The paint families Grammar CSS repaints on a vendor part through a stamp of the subject compound, as style findings. */
function styleFindings({ file, selector, families, stamps, references, allowed, rule, grammar, propDefs }: { file: string; selector: string; families: readonly string[]; stamps: ReadonlyMap<string, readonly Stamp[]>; references: Record<string, Doc>; allowed: Allowed; rule: Doc; grammar: Doc; propDefs: ReadonlyMap<string, readonly string[]> }): StyleFinding[] {
  const found: StyleFinding[] = [];
  const subject = subjectCompound(selector);
  const subjectClasses = selectorClasses(subject);
  const tokens = [...subjectClasses.map((cls) => `.${cls}`), ...selectorAttributes(subject).map((attribute) => `[${attribute.name}]`)];
  const seen = new Set<string>();
  const inLockLayer = (rule.wraps ?? []).some((wrap: string) => LOCK_LAYER.test(wrap));
  for (const token of tokens) {
    const isAttr = token.startsWith('[');
    for (const entry of (stamps.get(token) ?? []).filter((candidate) => candidate.family === grammar.id)) {
      if (isAttr && subjectClasses.some((cls) => cls.startsWith('starci-') && !entry.classes.has(cls))) continue;
      const paints = references[entry.dir].parts[entry.part].paints;
      for (const family of families.filter((candidate) => paints.includes(candidate))) {
        const target = `${entry.name}.${entry.part}:${family}`;
        if (seen.has(target)) continue;
        seen.add(target);
        const grammarVal = familyValue(rule, family);
        const vendorVal = vendorDefaults(references[entry.dir], entry.part, family);
        if (inLockLayer && isVendorMirrorLock(grammarVal, vendorVal, propDefs)) continue;
        if (!allowed('style', target)) found.push({
          ...finding('style', file, 0, `${selector} restyles ${family} of HeroUI ${entry.name}.${entry.part}, which the vendor decides (stamp ${token} on ${entry.file}; override target style:${target})`),
          selector, part: `${entry.name}.${entry.part}`, property: family, wrapperRow: entry.file, family: grammar.id,
          grammarValue: grammarVal, vendorDefault: vendorVal,
        });
      }
    }
  }
  return found;
}

function cssFindings({ styles, references, stamps, allowed, grammarFor }: { styles: readonly SourceText[]; references: Record<string, Doc>; stamps: ReadonlyMap<string, readonly Stamp[]>; allowed: Allowed; grammarFor: (file: string) => Doc }): ParityFinding[] {
  const vendor = {
    classes: new Set<string>(Object.values(references).flatMap((reference) => reference.css.classes)),
    slots: new Set<string | null>(Object.values(references).flatMap((reference) => reference.css.dataSlots)),
  };
  const propDefs = customPropertyDefs(styles);
  const found: ParityFinding[] = [];
  for (const { file, text } of styles.filter((sheet) => grammarFor(sheet.file)?.vendor?.parity === 'strict')) {
    for (const rule of cssRules(text)) {
      const families = rule.wraps.some((wrap) => ACCESSIBILITY_MEDIA.test(wrap)) ? [] : repaintFamilies(rule);
      for (const selector of rule.selectors) {
        found.push(...slotFindings({ file, selector, vendor, allowed }), ...(families.length ? styleFindings({ file, selector, families, stamps, references, allowed, rule, grammar: grammarFor(file), propDefs }) : []));
      }
    }
  }
  return found;
}

/**
 * Every GRAMMAR_VENDOR_PARITY finding.
 *   references  { <dir>: parsed vendor reference }
 *   manifest    the parsed wrapper manifest ({schema, wrappers: [{file, wraps, delegates, overrides}]})
 *   grammars    source DNA declarations ({id, paths, vendor, arrangement}), loaded separately from the manifest
 *   sources     [{file, text}] Grammar .ts/.tsx (stories excluded), file relative to packages/grammar/src
 *   styles      [{file, text}] every Grammar .css; a sheet is judged only when its Grammar declares `parity: strict`
 */
export function parityFindings({ references: vendorReferences, manifest, sources, styles, grammars = [] }: { references: Record<string, Doc>; manifest: Doc; sources: readonly SourceText[]; styles: readonly SourceText[]; grammars?: readonly Doc[] }): ParityFinding[] {
  if (manifest?.schema !== WRAPPERS_SCHEMA) return [finding('manifest', 'contexts/grammar/wrappers.yaml', 0, `schema must be ${WRAPPERS_SCHEMA}`)];
  const wrappers: Doc[] = Array.isArray(manifest.wrappers) ? manifest.wrappers : [];
  const roleReference = vendorReferences.roles;
  if (roleReference?.schema !== 'starci/vendor-heroui-roles' || !roleReference.roles || typeof roleReference.roles !== 'object' || Array.isArray(roleReference.roles) || Object.keys(roleReference.roles).length === 0 || Object.values<Doc>(roleReference.roles).some((entry) => !entry || typeof entry.componentRole !== 'boolean' || !Array.isArray(entry.contracts))) return [finding('reference', 'vendor/heroui/roles.yaml', 0, 'the generated vendor role index is missing or malformed: regenerate the vendor reference')];
  const references = Object.fromEntries(Object.entries(vendorReferences).filter(([, reference]) => reference.component));
  const byName = new Map(Object.entries(references).map(([dir, reference]) => [reference.component, dir]));
  const vendorRoles = new Set(Object.entries<Doc>(vendorReferences.roles?.roles ?? {}).filter(([, declaration]) => declaration.componentRole).map(([role]) => role));
  const rows = new Map<string, Doc>(wrappers.map((row): [string, Doc] => [row.file, row]));
  const known = new Set(sources.map((source) => source.file));
  const { allowed, stale, problems } = declaredOverrides(wrappers);
  const grammarFor = (file: string): Doc => grammarOf(file, grammars);
  const strictOf = (file: string): boolean => grammarFor(file)?.vendor?.parity === 'strict';
  return [
    ...grammarFindings(grammars, [...sources, ...styles].map((source) => source.file)),
    ...wrappers.filter((row) => !known.has(row.file)).map((row) => finding('undeclared', row.file, 0, 'the manifest names a file that does not exist')),
    ...problems,
    ...sources.flatMap(({ file, text }) => [
      ...wrapperFindings({ file, text, row: rows.get(file), references, byName, allowed, strict: strictOf(file) }),
      ...roleFindings({ file, text, allowed, vendorRoles, roleDeclarations: roleReference.roles, finding }),
    ]),
    ...cssFindings({ styles, references, stamps: stampsOf(sources, rows, byName, references, grammarFor), allowed, grammarFor }),
    ...stale(),
  ];
}

/** Pin findings: the manifest differs from the digest its pin records. */
export function pinFindings({ file, text, pinned }: { file: string; text: unknown; pinned: string | undefined }): ParityFinding[] {
  if (pinned === undefined) return [finding('pin', file, 0, 'no pin records this manifest: record its sha256 in its pin file')];
  const digest = manifestDigest(text);
  return digest === pinned ? [] : [finding('pin', file, 0, `its digest ${digest.slice(0, 12)} is not the pinned one (${String(pinned).slice(0, 12)}): an added override or a changed row records the new digest in its pin file in the same commit`)];
}
