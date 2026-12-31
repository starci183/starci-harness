// dead-exports.mts - code nobody uses: a name an owner hands out that no file outside it takes, and a file no root leads to.
import fs from 'node:fs';
import path from 'node:path';
import { contractOf, openapiHeadPath } from '../../contract-kind.mjs';
import { isHttpApp } from '../../slots.mjs';
import { globExpression } from '../../../lib/glob.mjs';
import type { Ask } from '../ask.mjs';
import type { Link } from '../leads.mjs';
import { reachedFrom } from '../reach.mjs';
import type { Judging, TreeRule } from '../rule.mjs';
import type { SideTree } from '../side-tree.mjs';
import { atOf, placeOf } from '../skeleton.mjs';
import type { At, Skeleton, Use, Value } from '../skeleton.mjs';

const PACKAGE_ENTRIES = ['src/index.ts', 'src/index.tsx', 'index.ts', 'index.tsx'];
const OWNER_ENTRIES = ['index.ts', 'index.tsx'];
const CHAIN_DEPTH = 6;
/** Tiers whose files no app serves. */
const UNJUDGED_TIERS: ReadonlySet<string> = new Set(['none', 'e2e', 'fixtures', 'route']);
/** What a shipped capability hands out for a rule to send code to, before any code goes there: `be-input-bounded` asks a free-form object for `MaxJsonBytes`. */
const STANDARD_EXPORTS = [{ root: 'modules/platform/graphql', name: 'MaxJsonBytes' }];

type OwnerRoot = SideTree['ownerRoots'] extends ReadonlyMap<string, infer Root> ? Root : never;

/** The entry of an owner, or null when none is part of the source. */
export const entryOf = (tree: SideTree, unit: string, owner: OwnerRoot): string | null => {
  const declared = tree.config.owners.find(item => item.id === unit)?.entry;
  if (declared !== undefined && tree.files.has(declared)) return declared;
  return (owner.tier === 'package' ? PACKAGE_ENTRIES : OWNER_ENTRIES).map(name => (owner.root ? `${owner.root}/${name}` : name)).find(rel => tree.files.has(rel)) ?? null;
};

/** The further entries the slot of an owner names; one with a `*` is every file it matches. */
const furtherEntries = ({ tree, ask }: Judging, entry: string): readonly string[] => {
  const { slot, root = '' } = ask.classify(entry);
  return (slot === undefined ? [] : ask.slot(slot)?.entries ?? []).flatMap((name) => {
    const pattern = globExpression(`${root}/${name}`);
    return name.includes('*') ? [...tree.files.keys()].filter(rel => pattern.test(rel)) : [`${root}/${name}`].filter(rel => tree.files.has(rel));
  });
};

/** The names an entry writes as exported, each with its place; a star gives none, for an entry may hold none. */
const exportedNames = (skeleton: Skeleton): ReadonlyMap<string, At> => {
  const names = new Map<string, At>();
  const add = (name: string, at: At): void => { if (!names.has(name)) names.set(name, at); };
  for (const item of skeleton.declarations) if (item.exported) add(item.exported === 'default' ? 'default' : item.name, item.at);
  for (const item of skeleton.lists ?? []) add(item.as, item.at);
  for (const use of skeleton.uses) if (use.form === 'export') for (const item of use.names ?? []) add(item.as, item.at);
  if (skeleton.gives) add('default', skeleton.gives.at);
  return names;
};

// -- who takes what ----------------------------------------------------------------------------------

/** What an import takes: the whole of the module, or names, each with the name a re-export passes it on by. */
interface Taken { readonly all: boolean; readonly pairs: readonly { readonly name: string; readonly passed: string | null }[] }
const ALL: Taken = { all: true, pairs: [] };

const takenBy = (use: Use | undefined): Taken => {
  if (!use || use.form === 'import-equals') return ALL;
  const members = (use.members ?? []).map(name => ({ name, passed: null }));
  if (!use.names) return use.form === 'import' || members.length > 0 ? { all: false, pairs: members } : ALL;
  const isPassed = use.form === 'export';
  if (use.names.some(item => item.name === '*') && !use.members) return ALL;
  return { all: false, pairs: [...use.names.filter(item => item.name !== '*').map(item => ({ name: item.name, passed: isPassed ? item.as : null })), ...members] };
};

/** An import that counts as a use of a file: one of the source, or one of a test that may count. */
type Taking = Pick<Link, 'from' | 'to' | 'reexport' | 'use'>;

const DOOR_SPEC = /^src\/features\/(?:webhooks|realtime)\/.+\.(?:webhook|gateway|subscription|controller)\.spec\.ts$/u;
const BUILDER = /^src\/tests\/fixtures\/builders\/.+\.builder\.ts$/u;
const WORLD_SLOTS: ReadonlySet<string> = new Set(['be.tests.world', 'be.tests.world.kit']);

/** The tests whose imports count: a unit spec can only provide a token or type the entry hands out, and the world wires the capabilities the apps do. */
const isConsumer = ({ params, classify }: Ask, rel: string): boolean => {
  const specs = [...(params?.unitRoles ?? []).map((role: { readonly spec: string }) => role.spec), ...(params?.logicRoles ?? []).map((role: string) => `${role}.spec`)];
  if ((/^(?:src|apps)\//u.test(rel) && specs.some(spec => rel.endsWith(`.${spec}.ts`))) || DOOR_SPEC.test(rel) || BUILDER.test(rel)) return true;
  const { slot, status } = classify(rel);
  return slot !== undefined && WORLD_SLOTS.has(slot) && status !== 'forbidden' && /\.tsx?$/u.test(rel);
};

/** The one provider an integration spec counts for: the one its folder names. */
const providerOf = ({ classify }: Ask, rel: string): string | null => {
  const { slot, status, bindings } = classify(rel);
  return slot === 'be.tests.integration' && status !== 'forbidden' ? bindings?.['capability'] ?? null : null;
};
const isOfProvider = (tree: SideTree, rel: string, provider: string): boolean => {
  const owner = tree.config.hfs.ownerOf(rel);
  return owner?.slot === `be.integrations.${provider}` || (owner?.slot === 'be.integrations' && owner.bindings['provider'] === provider);
};

const testTakings = ({ tree, ask }: Judging): readonly Taking[] => [...tree.sources.values()].flatMap(({ rel, skeleton, package: isPackage }) => {
  if (isPackage || tree.files.has(rel)) return [];
  const isAny = isConsumer(ask, rel);
  const provider = isAny ? null : providerOf(ask, rel);
  if (!isAny && provider === null) return [];
  return skeleton.uses.flatMap((use) => {
    const to = use.form === 'import' || use.form === 'export' ? tree.lead(rel, use.specifier) : null;
    return to !== null && tree.files.has(to) && (provider === null || isOfProvider(tree, to, provider)) ? [{ from: rel, to, reexport: false, use }] : [];
  });
});

interface Used { all: boolean; readonly names: Set<string> }

/** Answers what is taken from one entry of an owner, straight or from a file it passes on. */
const createUses = (judging: Judging): ((entry: string, unit: string, siblings: ReadonlySet<string>) => Used) => {
  const { tree } = judging;
  const to = new Map<string, Taking[]>();
  for (const taking of [...tree.links, ...testTakings(judging)]) {
    const known = to.get(taking.to);
    if (known) known.push(taking); else to.set(taking.to, [taking]);
  }
  const unitOf = (rel: string): string | null => {
    if (tree.files.has(rel)) return tree.unit(rel);
    const owner = tree.config.hfs.ownerOf(rel);
    return owner ? `${owner.slot}:${owner.root}` : null;
  };

  /** Whether a name a file passes on is taken further on. A passing file nobody imports is an entry of the framework and takes it; an unused entry of an owner does not. */
  const isTakenOn = (file: string, passed: string, depth: number, seen: ReadonlySet<string>): boolean => {
    if (seen.has(file) || depth >= CHAIN_DEPTH) return true;
    if (!to.get(file)?.length) {
      const owner = tree.files.get(file)?.owner;
      return !owner || tree.config.hfs.slot(owner.slot)?.tier === 'app';
    }
    const next = takenOf(file, null, depth + 1, new Set([...seen, file]));
    return next.all || next.names.has(passed);
  };
  /** What the importers of a file take from it, those of the owner `unit` left out. */
  function takenOf(file: string, unit: string | null, depth: number, seen: ReadonlySet<string>): Used {
    const used: Used = { all: false, names: new Set() };
    for (const taking of to.get(file) ?? []) {
      if (unit !== null && unitOf(taking.from) === unit) continue;
      const taken = takenBy(taking.use);
      used.all ||= taken.all;
      for (const { name, passed } of taken.pairs) if (!used.names.has(name) && (passed === null || isTakenOn(taking.from, passed, depth, seen))) used.names.add(name);
    }
    return used;
  }

  /** The names an entry passes on that somebody outside takes from the file behind it. */
  const takenBehind = (entry: string, unit: string): string[] => (tree.from.get(entry) ?? []).flatMap((link) => {
    const passing = takenBy(link.use);
    if (!link.reexport || passing.all || tree.unit(link.to) !== unit) return [];
    const inner = takenOf(link.to, unit, 0, new Set([entry, link.to]));
    return passing.pairs.flatMap(({ name, passed }) => (passed !== null && (inner.all || inner.names.has(name)) ? [passed] : []));
  });

  return (entry, unit, siblings) => {
    const used = takenOf(entry, unit, 0, new Set([entry]));
    for (const name of takenBehind(entry, unit)) used.names.add(name);
    // What another entry of the owner imports is part of the signature of that entry.
    const inside = siblings.has(entry) ? to.get(entry) ?? [] : [];
    for (const taking of inside) {
      if (taking.reexport || taking.from === entry || !siblings.has(taking.from)) continue;
      const taken = takenBy(taking.use);
      used.all ||= taken.all;
      for (const { name } of taken.pairs) used.names.add(name);
    }
    return used;
  };
};

const judgeExports = (judging: Judging): void => {
  const { tree, report } = judging;
  const usesOf = createUses(judging);
  for (const [unit, owner] of tree.ownerRoots) {
    const entry = owner.tier === 'app' ? null : entryOf(tree, unit, owner);
    if (entry === null) continue;
    const siblings = new Set(furtherEntries(judging, entry));
    for (const file of new Set([entry, ...siblings])) {
      const skeleton = tree.files.get(file)?.skeleton;
      const used = usesOf(file, unit, siblings);
      if (!skeleton || used.all) continue;
      for (const [name, at] of exportedNames(skeleton)) {
        if (used.names.has(name) || STANDARD_EXPORTS.some(item => item.name === name && owner.root.endsWith(item.root))) continue;
        report('HFS_UNUSED_EXPORT', file, atOf(placeOf(at).line, 1), `${file} exports ${name}, but no production file outside ${owner.root || 'the repository root'} imports it; remove the export (only a unit role spec, a fixture builder, a test world file, or an integration spec of this integration's own provider folder counts besides production files).`);
      }
    }
  }
};

// -- what nothing leads to -----------------------------------------------------------------------------

const CONFIG_ENDINGS = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '/index.ts', '/index.tsx', '/index.js'];
const RELATIVE_STRING = /['"`](\.{1,2}\/[^'"`\s]+)['"`]/gu;

/** The sources a framework config of an app names by a relative string: next.config.ts gives next-intl its request config. */
const configRoots = ({ tree, ask }: Judging): readonly string[] => tree.config.apps.flatMap((app) => {
  const folder = `apps/${app.name}`;
  const absolute = path.join(tree.config.root, 'apps', app.name);
  const names = fs.existsSync(absolute) ? fs.readdirSync(absolute) : [];
  return names.filter(name => /\.[cm]?[jt]sx?$/u.test(name) && ask.slotOf(`${folder}/${name}`) === 'fe.app.next').flatMap((name) => {
    const text = fs.readFileSync(path.join(absolute, name), 'utf8');
    return [...text.matchAll(RELATIVE_STRING)].flatMap((match) => {
      const target = path.posix.join(folder, match[1] ?? '');
      return CONFIG_ENDINGS.map(ending => `${target}${ending}`).find(rel => tree.files.has(rel)) ?? [];
    });
  });
});

/** The value a value ends at: the initializer of the constant it names, however often it is renamed. */
const settledValue = (tree: SideTree, file: string, value: Value | undefined, depth = 0): { readonly file: string; readonly value: Value } | null => {
  if (value?.is !== 'name') return value ? { file, value } : null;
  const found = tree.names.written(file, value.name)?.found;
  const constant = found?.is === 'declared' ? found.declarations.find(item => item.is === 'variable') : undefined;
  return found?.is === 'declared' && constant?.is === 'variable' && depth < CHAIN_DEPTH ? settledValue(tree, found.file, constant.value, depth + 1) : null;
};

/** `export const OPERATIONS = defineOperations({…})` of `platform/operations` with an operation in it: `app emit` reads it, so no import has to. */
const isOperationTable = ({ tree, ask }: Judging, rel: string): boolean => {
  const found = tree.names.exported(rel, 'OPERATIONS');
  const constant = found?.is === 'declared' ? found.declarations.find(item => item.is === 'variable') : undefined;
  const table = found?.is === 'declared' && constant?.is === 'variable' ? settledValue(tree, found.file, constant.value) : null;
  if (table?.value.is !== 'call' || table.value.of.is !== 'name') return false;
  const entries = settledValue(tree, table.file, table.value.args[0])?.value;
  return entries?.is === 'object' && (entries.entries.length > 0 || (entries.spreads ?? []).length > 0) && ask.isPlatform([ask.origin(table.file, table.value.of.name)], 'defineOperations', 'operations');
};

/** The files `app emit` reads by their path: the operations of an HTTP app and the head of the document of a `rest` one. */
const contractRoots = (judging: Judging): readonly string[] => judging.tree.config.apps.flatMap((app) => {
  const { files } = judging.tree;
  const head = openapiHeadPath(app.name);
  const operations = `apps/${app.name}/src/operations.ts`;
  const slot = files.get(operations)?.slot;
  const isServed = isHttpApp(app) && (slot === 'be.app.api' || slot === 'be.app.server') && isOperationTable(judging, operations);
  return [...(contractOf(app) === 'rest' && files.has(head) ? [head] : []), ...(isServed ? [operations] : [])];
});

const rootsOf = (judging: Judging): ReadonlySet<string> => {
  const { tree } = judging;
  const roots = new Set<string>([...configRoots(judging), ...contractRoots(judging)]);
  for (const { rel, tier, owner } of tree.files.values()) {
    const isRequired = tier === 'app' && owner && (tree.config.hfs.slot(owner.slot)?.requires ?? []).includes(rel.slice(owner.root.length + 1));
    if (tier === 'route' || isRequired) roots.add(rel);
  }
  for (const [unit, owner] of tree.ownerRoots) {
    const entry = owner.tier === 'package' ? entryOf(tree, unit, owner) : null;
    if (entry !== null) roots.add(entry);
  }
  return roots;
};

const judgeFiles = (judging: Judging): void => {
  const { tree, report } = judging;
  const reached = reachedFrom(tree, rootsOf(judging));
  for (const { rel, tier } of tree.files.values()) {
    if (tier === null || UNJUDGED_TIERS.has(tier) || reached.has(rel)) continue;
    report('HFS_UNUSED_FILE', rel, atOf(1, 1), `${rel} is not reached from any root (an app main.ts or app.module.ts, a registered operation contract, the openapi.ts of a rest app, a route file, a package entry): nothing consumes it. Delete the file, or import it where it is used (a spec alone does not count).`);
  }
};

export const DEAD_EXPORT_RULES: readonly TreeRule[] = [
  { codes: ['HFS_UNUSED_EXPORT'], sides: ['be', 'fe'], judge: judgeExports },
  { codes: ['HFS_UNUSED_FILE'], sides: ['be', 'fe'], judge: judgeFiles },
];
