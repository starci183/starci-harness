// tiers.mts - who may import whom: the matrix of tiers (packages/hfs/catalog/slot `tiers`), the layers of components, one app and one trigger kind apart from another, and owners in a ring.
import type { ImportVerdict } from '../../slots.mjs';
import { byCodeUnit } from '../../../lib/list.mjs';
import { ringsOf, ringThrough } from '../cycles.mjs';
import type { Link } from '../leads.mjs';
import { isEntityListImport, isRegistry } from '../registry.mjs';
import type { Judging, TreeRule } from '../rule.mjs';

/** What the resolver adds to a refusal, by its reason. */
interface Refusal extends ImportVerdict {
  readonly fromTier?: string | null;
  readonly toTier?: string | null;
  readonly mayImport: readonly string[];
  readonly kindRestriction?: { readonly from: readonly string[]; readonly to: readonly string[] };
  readonly slotRestriction?: { readonly to?: readonly string[] };
  readonly fromKind?: string | null;
  readonly toKind?: string | null;
  readonly fromLayer: string;
  readonly toLayer: string;
  readonly from: string;
  readonly to: string;
}

const tierWords = ({ fromTier, toTier, mayImport, kindRestriction, slotRestriction, fromKind, toKind }: Refusal): string => {
  if (slotRestriction?.to) return `a ${String(fromTier)} may import of the ${String(toTier)} tier only ${slotRestriction.to.join(', ')}`;
  if (!kindRestriction) return `a ${String(fromTier)} may import only ${mayImport.join(', ') || 'nothing'}; it imports a ${String(toTier)}`;
  return `a ${String(fromTier)} may import ${String(toTier)} owners only from kinds ${kindRestriction.from.join(', ')} to kinds ${kindRestriction.to.join(', ')}; it imports ${fromKind ?? 'no folder kind'} -> ${toKind ?? 'no folder kind'}`;
};
const WORDS: ReadonlyMap<string, (refusal: Refusal) => string> = new Map([
  ['tierDirection', tierWords],
  ['layerOrder', ({ fromLayer, toLayer }) => `a ${fromLayer} component may import only the layers after it; it imports a ${toLayer}`],
  ['crossApp', ({ from, to }) => `app ${from} imports app ${to}; apps never import each other, shared code is a packages/<pkg> slot`],
]);

/** The trigger kind of the feature that holds a file. */
const triggerOf = ({ tree }: Judging, rel: string): string | null => {
  const owner = tree.config.hfs.ownerOf(rel);
  return owner ? tree.config.hfs.slot(owner.slot)?.trigger ?? null : null;
};

/** The entry of `modules/api` may hand the generated bounds of its inputs to a hook: they are contract data, no operation. */
const isBoundsImport = ({ tree, ask }: Judging, link: Link): boolean => {
  const from = tree.files.get(link.from);
  const to = tree.files.get(link.to);
  if (tree.profile !== 'fe' || from?.tier !== 'hooks' || to?.slot !== 'fe.modules.api' || to.owner?.slot !== 'fe.modules' || to.owner.bindings['capability'] !== 'api') return false;
  const app = ask.classify(link.from).bindings?.['app'];
  const { root } = to.owner;
  if (app === undefined || app !== ask.classify(link.to).bindings?.['app'] || link.to !== `${root}/index.ts`) return false;
  const names = link.use?.names ?? [];
  return names.length > 0 && names.every((item) => {
    if (item.name === '*' || item.name === 'default') return false;
    const found = tree.names.exported(link.to, item.name);
    return found?.is === 'declared' && /(?:^|\/)__generated__\/input-bounds\.ts$/u.test(found.file) && ask.slotOf(found.file) === 'fe.transport.generated' && ask.ownerOf(found.file) === root;
  });
};

const judgeLink = (judging: Judging, link: Link): void => {
  const { tree, report } = judging;
  const verdict = tree.config.hfs.importAllowed(link.from, link.to) as Refusal;
  const words = WORDS.get(verdict.reason ?? '');
  if (verdict.allowed || !words) return;
  const isTier = verdict.reason === 'tierDirection';
  if (isTier && (isEntityListImport(judging.ask, link) || isBoundsImport(judging, link))) return;
  const isBackend = tree.profile === 'be';
  const isFeatures = isBackend && isTier && verdict.fromTier === 'feature' && verdict.toTier === 'feature';
  const fromKind = isFeatures ? triggerOf(judging, link.from) : null;
  const toKind = isFeatures ? triggerOf(judging, link.to) : null;
  const typeOnly = link.runtime ? '' : ' (type-only imports count)';
  if (fromKind !== null && toKind !== null && fromKind !== toKind) {
    report('BE_KIND_ISOLATION', link.from, link.at, `${link.from} -> ${link.to}: a ${fromKind} feature imports a ${toKind} feature${typeOnly}. Move shared logic to a domain service. Hand off work through a job, a realtime publication or a declared event bus.`);
    return;
  }
  const appCode = isBackend ? 'BE_SERVICE_ISOLATION' : 'FE_APP_ISOLATION';
  const tierCode = isBackend ? 'BE_TIER_DIRECTION' : 'FE_TIER_DIRECTION';
  const code = verdict.reason === 'crossApp' ? appCode : tierCode;
  report(isFeatures ? 'BE_FEATURE_IMPORTS_FEATURE' : code, link.from, link.at, `${link.from} -> ${link.to}: ${words(verdict)}${typeOnly}.`);
};

const judgeRings = ({ tree, ask, report }: Judging): void => {
  const graph = new Map<string, Set<string>>();
  const witness = new Map<string, Link>();
  const units = new Map<string, string | null>();
  // The registry is a unit of its own: it is composition by role, and closes no ring among capabilities through the owner it lies in.
  const readUnit = (rel: string): string | null => {
    if (tree.config.hfs.tierOf(rel) === 'none') return null;
    return isRegistry(ask, rel) ? `entity-registry:${rel}` : tree.unit(rel);
  };
  const unitOf = (rel: string): string | null => {
    let unit = units.get(rel);
    if (unit === undefined) units.set(rel, unit = readUnit(rel));
    return unit;
  };
  for (const link of tree.links) {
    const from = unitOf(link.from);
    const to = unitOf(link.to);
    if (from === null || to === null || from === to) continue;
    for (const unit of [from, to]) if (!graph.has(unit)) graph.set(unit, new Set());
    graph.get(from)?.add(to);
    if (!witness.has(`${from}\0${to}`)) witness.set(`${from}\0${to}`, link);
  }
  const label = (unit: string): string => unit.slice(unit.indexOf(':') + 1) || unit;
  for (const ring of ringsOf(graph)) {
    const way = ringThrough(graph, new Set(ring), [...ring].sort(byCodeUnit)[0] ?? '');
    const first = witness.get(`${String(way[0])}\0${String(way[1])}`);
    if (!first) continue;
    const more = ring.length > way.length - 1 ? ` (strongly connected with ${String(ring.length)} owners)` : '';
    report('ARCH_OWNER_CYCLE', first.from, first.at, `Owner cycle: ${way.map(label).join(' -> ')}${more}; type-only imports count.`);
  }
};

export const TIER_RULES: readonly TreeRule[] = [
  {
    codes: ['BE_TIER_DIRECTION', 'BE_FEATURE_IMPORTS_FEATURE', 'BE_KIND_ISOLATION', 'BE_SERVICE_ISOLATION', 'FE_TIER_DIRECTION', 'FE_APP_ISOLATION'], sides: ['be', 'fe'],
    judge(judging) { for (const link of judging.tree.links) judgeLink(judging, link); },
  },
  { codes: ['ARCH_OWNER_CYCLE'], sides: ['be', 'fe'], judge: judgeRings },
];
