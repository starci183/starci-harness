// fe-components.mts - the split of a component: its class names, its pure half and its connected entry, and what the lower layers and
// the pure half may not import.
import path from 'node:path';
import type { Judging, TreeRule } from '../../rule.mjs';
import type { Link } from '../../leads.mjs';
import { placeOf, type Use } from '../../skeleton.mjs';
import { feTreeOf, inSlot, isComponentFile, placeOfSpecifier, referencesOf, usesGrammarFragment, type FeFile } from './fe-kit.mjs';

const API_RULE = 'FE_COMPONENT_API';
const SPLIT_KINDS = new Set<string | null>(['blocks', 'pages', 'layouts', 'overlays']);

const judgeClassNames = ({ report }: Judging, file: FeFile): void => {
  if (!isComponentFile(file) || file.role === 'styles' || usesGrammarFragment(file.skeleton)) return;
  for (const use of file.skeleton.uses) {
    if (use.form !== 'import' || !use.runtime) continue;
    for (const item of use.names ?? []) if (item.as === 'cn' && !item.typeOnly) report(API_RULE, file.rel, item.at, 'Put reusable className declarations in a colocated classNames.ts file.');
  }
};

const judgeBasePair = (judging: Judging, file: FeFile): void => {
  if (usesGrammarFragment(file.skeleton)) return;
  const ownIndex = file.role === 'entry';
  const inTier = inSlot(file, 'fe.components', 'fe.feature') && SPLIT_KINDS.has(file.kind);
  for (const use of referencesOf(file.skeleton)) {
    if (use.form !== 'import' && use.form !== 'export') continue;
    const target = placeOfSpecifier(judging, file, use.specifier);
    // Past another owner's entry is ARCH_OWNER_EXPORT_BYPASS; inside one owner (the shared package) this is the one finding.
    if (target?.role === 'drawing' && target.root === file.root) {
      const sibling = /^\.\/[^/]+$/u.test(use.specifier);
      if (!(sibling && (ownIndex || !inTier))) judging.report(API_RULE, file.rel, use.from, `\`${use.specifier}\` reaches into another surface's pure half. Import that surface's connected export from its folder.`);
    }
    if (use.form !== 'export' || !ownIndex || !inTier) continue;
    for (const item of use.names ?? []) {
      if (!item.typeOnly && item.name !== '*' && /^[A-Z][A-Za-z0-9]*Base$/u.test(item.as)) judging.report(API_RULE, file.rel, item.at, `\`index.tsx\` re-exports \`${item.as}\`. The folder exports only its connected \`X\`; the pure \`XBase\` stays behind it.`);
    }
  }
};

const componentApi: TreeRule = {
  codes: [API_RULE], sides: ['fe'],
  judge(judging) {
    for (const file of feTreeOf(judging.tree).sources) {
      judgeClassNames(judging, file);
      judgeBasePair(judging, file);
    }
  },
};

const under = (roots: readonly string[], rel: string): string | null => [...roots].sort((a, b) => b.length - a.length).find(root => rel.startsWith(`${root}/`)) ?? null;

/** The first chain of runtime re-exports from an import to a file that is wanted, or null. */
const reaching = ({ tree }: Judging, first: Link, wanted: (rel: string) => boolean): readonly string[] | null => {
  const queue = [{ file: first.to, chain: [first.from, first.to] }];
  const seen = new Set<string>();
  for (const current of queue) {
    if (seen.has(current.file)) continue;
    seen.add(current.file);
    if (wanted(current.file)) return current.chain;
    for (const link of tree.from.get(current.file) ?? []) if (link.reexport && link.runtime) queue.push({ file: link.to, chain: [...current.chain, link.to] });
  }
  return null;
};

const LOWER_TIERS = new Set(['frames', 'composites', 'branches', 'leaves']);
/** The layer folder of a component file, when it lies under a component root. */
const tierOf = (components: readonly string[], rel: string): string | undefined => {
  const root = under(components, rel);
  return root === null ? undefined : rel.slice(root.length + 1).split('/')[0];
};

const PURE_DATA = 'FE_PURE_REACHES_DATA';
const WORLD_HOOK = 'FE_PURE_WORLD_HOOK';
const WORLD_IMPORT = 'FE_PURE_WORLD_IMPORT';
const WORLD_HOOKS = new Set(['createContext', 'useContext', 'useSyncExternalStore']);

/**
 * A pure `component.tsx` imports no hook of the world, and neither router nor locale. In a lower tier the router, the locale and the
 * hooks it reaches are FE_COMPONENT_WORLD_OWNERSHIP's.
 */
const judgePureModule = ({ report }: Judging, rel: string, uses: readonly Use[], lower: boolean): void => {
  for (const use of uses) {
    if (use.form !== 'import' || !use.runtime) continue;
    if (use.specifier === 'react') {
      for (const item of use.names ?? []) {
        if (item.typeOnly) continue;
        // The whole module, by its namespace or default import, reaches every hook of it.
        if (item.name === '*' || item.name === 'default') report(WORLD_HOOK, rel, use.from, `Pure component.tsx imports * as ${item.as}; its connected index.tsx owns application/world state.`);
        else if (WORLD_HOOKS.has(item.name)) report(WORLD_HOOK, rel, item.at, `Pure component.tsx imports ${item.name}; its connected index.tsx owns application/world state.`);
      }
    }
    if (!lower && (use.specifier === 'next/navigation' || use.specifier === 'next-intl') && use.names) {
      report(WORLD_IMPORT, rel, use.from, `Pure component.tsx imports ${use.specifier}; its connected index.tsx owns router and locale context.`);
    }
  }
};

const componentWorld: TreeRule = {
  codes: [PURE_DATA, WORLD_HOOK, WORLD_IMPORT], sides: ['fe'],
  judge(judging) {
    const { tree, report } = judging;
    const { components, hooks, transport } = tree.config.frontend;
    for (const file of feTreeOf(tree).files.values()) {
      if (under(components, file.rel) === null || path.posix.basename(file.rel).toLowerCase() !== 'component.tsx') continue;
      const lower = LOWER_TIERS.has(tierOf(components, file.rel) ?? '');
      for (const link of lower ? [] : tree.from.get(file.rel) ?? []) {
        if (link.runtime && reaching(judging, link, rel => under(hooks, rel) !== null || under(transport, rel) !== null)) report(PURE_DATA, file.rel, link.at, 'Pure component.tsx cannot reach hooks or API transport through an alias, relative import, package, or barrel.');
      }
      judgePureModule(judging, file.rel, file.skeleton.uses, lower);
    }
  },
};

const OWNERSHIP = 'FE_COMPONENT_WORLD_OWNERSHIP';
const NAVIGATION_NAMES = new Set(['useParams', 'usePathname', 'useRouter', 'useSearchParams', 'useSelectedLayoutSegment', 'useSelectedLayoutSegments']);
const INTL_NAMES = new Set(['useLocale', 'useMessages', 'useNow', 'useTimeZone', 'useTranslations']);

/** Whether a name of a module reads the product world: router, locale, session or data. */
const isWorldName = (specifier: string, name: string): boolean => {
  if (specifier === 'next-intl') return INTL_NAMES.has(name);
  if (specifier === 'next/navigation' || /(?:^|\/)i18n\/navigation$/u.test(specifier)) return NAVIGATION_NAMES.has(name);
  // The request hooks of SWR are FE_SWR_OUTSIDE_FAMILY's; its cache is world all the same.
  if (specifier === 'swr') return name === 'useSWRConfig';
  return specifier === 'next-auth/react' && name === 'useSession';
};
const WORLD_MODULES = new Set(['next-intl', 'next/navigation', 'next-auth/react']);
/** The two modules the pure half of a component takes nothing from. */
const PURE_MODULES = new Set(['next-intl', 'next/navigation']);

/** The layers under a block own browser interaction only: they import no hook outside `hooks/ui`, no transport and no name of the world. */
const worldOwnership: TreeRule = {
  codes: [OWNERSHIP], sides: ['fe'],
  judge(judging) {
    const { tree, report } = judging;
    const { components, hooks, transport } = tree.config.frontend;
    for (const file of feTreeOf(tree).files.values()) {
      const tier = tierOf(components, file.rel);
      // A connected file keeps `hooks/ui`; the pure half takes no hook at all.
      const pure = path.posix.basename(file.rel).toLowerCase() === 'component.tsx';
      const isWorld = (rel: string): boolean => {
        const hookRoot = under(hooks, rel);
        return under(transport, rel) !== null || (hookRoot !== null && (pure || rel.slice(hookRoot.length + 1).split('/')[0] !== 'ui'));
      };
      if (tier === undefined || !LOWER_TIERS.has(tier) || !/\.[cm]?tsx$/iu.test(file.rel)) continue;
      const links = tree.from.get(file.rel) ?? [];
      const named = file.skeleton.uses.filter(use => use.form === 'import' && use.runtime).flatMap(use => (use.names ?? [])
        .filter(item => !item.typeOnly && ((pure && PURE_MODULES.has(use.specifier)) || (item.name === '*' ? WORLD_MODULES.has(use.specifier) : isWorldName(use.specifier, item.name)))).map(item => item.at));
      const reached = links.filter(link => link.runtime && reaching(judging, link, isWorld)).map(link => link.at);
      // Each import is told, a line once.
      const lines = new Map([...named, ...reached].sort((a, b) => a - b).map(at => [placeOf(at).line, at]));
      for (const at of lines.values()) report(OWNERSHIP, file.rel, at, `${tier} may own intrinsic browser interaction but cannot own product-world, navigation, locale, session or data lifecycle: take what it shows as props.`);
    }
  },
};

export const FE_COMPONENT_RULES: readonly TreeRule[] = [componentApi, componentWorld, worldOwnership];
