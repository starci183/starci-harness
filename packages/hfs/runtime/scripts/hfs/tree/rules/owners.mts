// owners.mts - an owner is entered through its entry, and an entry names what it hands out.
import type { OwnerRecord } from '../../architecture/config.mjs';
import { globExpression } from '../../../lib/glob.mjs';
import { isRegistry, mayImportRegistry } from '../registry.mjs';
import type { Judging, TreeRule } from '../rule.mjs';
import { atOf } from '../skeleton.mjs';
import { refusalOf } from './tiers.mjs';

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
  const byRoot = new Map<string, Owner>();
  for (const owner of owners) if (!byRoot.has(owner.root)) byRoot.set(owner.root, owner);
  /** The owner whose root is the nearest at or above the file. */
  const ownerOf = (rel: string): Owner | null => {
    for (let at = rel.length; at > 0; at = rel.lastIndexOf('/', at - 1)) {
      const owner = byRoot.get(rel.slice(0, at));
      if (owner) return owner;
    }
    return null;
  };
  for (const link of tree.links) {
    const owner = ownerOf(link.to);
    if (!owner || owner.id === ownerOf(link.from)?.id || owner.isEntry(link.to)) continue;
    // An import that may not stand at all is said by its tier, not once more by the door it takes.
    if (refusalOf(judging, link)) continue;
    // A builder of the test world arranges rows at the level of the schema, so it may take the entities of any capability.
    if (ask.slotOf(link.from) === 'be.tests.fixtures.builders' && ask.slotOf(link.to) === 'be.persistence') continue;
    if (isRegistry(ask, link.to) && mayImportRegistry(ask, link.to, link.from)) continue;
    report('ARCH_OWNER_EXPORT_BYPASS', link.from, link.at, `Cross-owner dependency must enter ${owner.id} through ${owner.entry}.`);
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
