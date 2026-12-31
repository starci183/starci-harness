// registry.mts - the entity registry (contexts/code/data.md): the one file whose slot plays `role: entity-registry`. It lists the `<c>Entities` of every capability by
// database, so it is the one platform file that imports the entries of domain capabilities, and only for that name; and it is imported by deep path only from the files its slot names.
import { braceVariants, globExpression } from '../../lib/glob.mjs';
import type { Ask } from './ask.mjs';
import type { Link } from './leads.mjs';

const CONTRIBUTING_TIERS: ReadonlySet<string> = new Set(['domain', 'platform', 'projections']);

/** `orderItemsEntities` of the capability `order-items`. */
export const entityListName = (capability: string): string => `${capability.replaceAll(/-([a-z0-9])/gu, (_, next: string) => next.toUpperCase())}Entities`;

export const isRegistry = (ask: Ask, rel: string): boolean => {
  const slot = ask.slotOf(rel);
  return slot !== null && ask.slot(slot)?.role === 'entity-registry';
};

/** Whether the slot of the registry admits a file as its importer. */
export const mayImportRegistry = (ask: Ask, registry: string, rel: string): boolean => {
  const slot = ask.slotOf(registry);
  return ((slot === null ? undefined : ask.slot(slot)?.importedBy) ?? []).some(pattern => braceVariants(pattern).some(variant => globExpression(variant).test(rel)));
};

/** The registry naming the entity list of a capability, from the entry of it and nothing else with it. */
export const isEntityListImport = (ask: Ask, link: Link): boolean => {
  if (!isRegistry(ask, link.from)) return false;
  const owner = ask.ownerOf(link.to);
  if (owner === null || !CONTRIBUTING_TIERS.has(ask.tierOf(link.to) ?? '') || link.to !== `${owner}/index.ts`) return false;
  const names = link.use?.form === 'import' ? link.use.names ?? [] : [];
  const wanted = entityListName(owner.split('/').at(-1) ?? '');
  return names.length > 0 && names.every(item => item.name === wanted);
};
