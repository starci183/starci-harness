// tiers.mts - who may import whom: the matrix of tiers (packages/hfs/catalog/slot `tiers`), the layers of components, one app and one trigger kind apart from another.
import type { ImportVerdict } from '../../slot/slots.mjs';
import type { Link } from '../leads.mjs';
import { isEntityListImport } from '../registry.mjs';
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

/** Why an import may not stand at all, whatever door it takes; null when it may. */
export const refusalOf = (judging: Judging, link: Link): Refusal | null => {
  const verdict = judging.tree.config.hfs.importAllowed(link.from, link.to) as Refusal;
  if (verdict.allowed || !WORDS.has(verdict.reason ?? '')) return null;
  return verdict.reason === 'tierDirection' && (isEntityListImport(judging.ask, link) || isBoundsImport(judging, link)) ? null : verdict;
};

const judgeLink = (judging: Judging, link: Link): void => {
  const { tree, report } = judging;
  const verdict = refusalOf(judging, link);
  const words = WORDS.get(verdict?.reason ?? '');
  if (!verdict || !words) return;
  const isTier = verdict.reason === 'tierDirection';
  const isBackend = tree.profile === 'be';
  const isFeatures = isBackend && isTier && verdict.fromTier === 'feature' && verdict.toTier === 'feature';
  const fromKind = isFeatures ? triggerOf(judging, link.from) : null;
  const toKind = isFeatures ? triggerOf(judging, link.to) : null;
  const typeOnly = link.runtime ? '' : ' (type-only imports count)';
  if (fromKind !== null && toKind !== null && fromKind !== toKind) {
    report('BE_FEATURE_IMPORTS_FEATURE', link.from, link.at, `${link.from} -> ${link.to}: a ${fromKind} feature imports a ${toKind} feature${typeOnly}. Move the shared code to modules/domain; hand off work through a job, a realtime publication or a declared event bus.`);
    return;
  }
  const appCode = isBackend ? 'BE_SERVICE_ISOLATION' : 'FE_APP_ISOLATION';
  const tierCode = isBackend ? 'BE_TIER_DIRECTION' : 'FE_TIER_DIRECTION';
  const code = verdict.reason === 'crossApp' ? appCode : tierCode;
  const next = isFeatures ? ' Move the shared code to modules/domain.' : code === 'BE_SERVICE_ISOLATION' ? ' Call the sibling through its API client or consume its events.' : '';
  report(isFeatures ? 'BE_FEATURE_IMPORTS_FEATURE' : code, link.from, link.at, `${link.from} -> ${link.to}: ${words(verdict)}${typeOnly}.${next}`);
};

export const TIER_RULES: readonly TreeRule[] = [
  {
    codes: ['BE_TIER_DIRECTION', 'BE_FEATURE_IMPORTS_FEATURE', 'BE_SERVICE_ISOLATION', 'FE_TIER_DIRECTION', 'FE_APP_ISOLATION'], sides: ['be', 'fe'],
    judge(judging) { for (const link of judging.tree.links) judgeLink(judging, link); },
  },
];
