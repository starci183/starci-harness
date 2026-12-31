// owners.mts - an owner is entered through its entry, and an entry names what it hands out.
import type { OwnerRecord } from '../../architecture/config.mjs';
import { globExpression } from '../../../lib/glob.mjs';
import { sameOrUnder } from '../../../lib/path-key.mjs';
import type { Link } from '../leads.mjs';
import { isRegistry, mayImportRegistry } from '../registry.mjs';
import type { Judging, TreeRule } from '../rule.mjs';
import { atOf } from '../skeleton.mjs';

interface Owner extends OwnerRecord {
  /** The files its slot names as entries beside the first. */
  readonly declared: readonly string[];
  isEntry(rel: string): boolean;
}

const ownersOf = ({ tree, ask }: Judging): readonly Owner[] => tree.config.owners.map((owner): Owner => {
  const { slot, root = '' } = ask.classify(owner.entry);
  const names = slot === undefined ? [] : ask.slot(slot)?.entries ?? [];
  const declared = names.filter(name => !name.includes('*')).map(name => `${root}/${name}`);
  const patterns = names.filter(name => name.includes('*')).map(name => globExpression(`${root}/${name}`));
  const entries = new Set([owner.entry, ...declared, ...tree.packageEntries(owner.root)]);
  return { ...owner, declared, isEntry: rel => entries.has(rel) || patterns.some(pattern => pattern.test(rel)) };
}).sort((a, b) => b.root.length - a.root.length);

/** Where an import comes into another owner past its entries, re-exports followed: the owner, the file and how many imports it took. */
const bypassOf = ({ tree }: Judging, ownerOf: (rel: string) => Owner | null, link: Link): { readonly owner: Owner; readonly target: string; readonly steps: number } | null => {
  const source = ownerOf(link.from);
  const steps = new Map([[link.to, 1]]);
  // The map grows while it is walked.
  for (const [file, step] of steps) {
    const owner = ownerOf(file);
    if (owner && owner.id !== source?.id) return owner.isEntry(file) ? null : { owner, target: file, steps: step };
    for (const next of tree.from.get(file) ?? []) if (next.reexport && !steps.has(next.to)) steps.set(next.to, step + 1);
  }
  return null;
};

const judgeEntries = ({ tree, report }: Judging, owners: readonly Owner[]): void => {
  for (const owner of owners) {
    if (!tree.files.has(owner.entry)) {
      report('ARCH_OWNER_EXPORT_BYPASS', owner.entry, atOf(1, 1), `Owner ${owner.id} public entry is outside the configured TypeScript programs, so its boundary cannot be checked.`);
      continue;
    }
    for (const entry of new Set([owner.entry, ...owner.declared])) {
      for (const use of tree.files.get(entry)?.skeleton.uses ?? []) {
        if (use.form === 'export' && !use.names) report('ARCH_OWNER_EXPORT_STAR', entry, use.from, `Owner ${owner.id} public entry must use explicit named exports rather than export *.`);
      }
    }
  }
};

const judgeImports = (judging: Judging, owners: readonly Owner[]): void => {
  const { tree, ask, report } = judging;
  const known = new Map<string, Owner | null>();
  const ownerOf = (rel: string): Owner | null => {
    let owner = known.get(rel);
    if (owner === undefined) known.set(rel, owner = owners.find(item => sameOrUnder(rel, item.root)) ?? null);
    return owner;
  };
  for (const link of tree.links) {
    const found = bypassOf(judging, ownerOf, link);
    if (!found) continue;
    // A builder of the test world arranges rows at the level of the schema, so it may take the entities of any capability.
    if (ask.slotOf(link.from) === 'be.tests.fixtures.builders' && ask.slotOf(found.target) === 'be.persistence') continue;
    if (found.steps === 1 && isRegistry(ask, found.target) && mayImportRegistry(ask, found.target, link.from)) continue;
    report('ARCH_OWNER_EXPORT_BYPASS', link.from, link.at, `Cross-owner dependency must enter ${found.owner.id} through ${found.owner.entry}.`);
  }
};

export const OWNER_RULES: readonly TreeRule[] = [{
  codes: ['ARCH_OWNER_EXPORT_BYPASS', 'ARCH_OWNER_EXPORT_STAR'], sides: ['be', 'fe'],
  judge(judging) {
    const owners = ownersOf(judging);
    judgeEntries(judging, owners);
    judgeImports(judging, owners);
  },
}];
