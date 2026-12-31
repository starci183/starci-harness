// fe-components.mts - the split of a component: its class names, its pure half and its connected entry, and what the lower layers and
// the pure half may not import.
import path from 'node:path';
import type { Judging, TreeRule } from '../rule.mjs';
import type { Link } from '../leads.mjs';
import type { Use } from '../skeleton.mjs';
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
    if (placeOfSpecifier(judging, file, use.specifier)?.role === 'drawing') {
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

const DEEP_HOOK = 'FE_COMPONENT_DEEP_HOOK_IMPORT';
const PURE_DATA = 'FE_PURE_REACHES_DATA';
const WORLD_HOOK = 'FE_PURE_WORLD_HOOK';
const WORLD_IMPORT = 'FE_PURE_WORLD_IMPORT';
const WORLD_HOOKS = new Set(['createContext', 'useContext', 'useSyncExternalStore']);

/** A pure `component.tsx` imports no hook of the world, and neither router nor locale. */
const judgePureModule = ({ report }: Judging, rel: string, uses: readonly Use[]): void => {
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
    if ((use.specifier === 'next/navigation' || use.specifier === 'next-intl') && use.names) {
      report(WORLD_IMPORT, rel, use.from, `Pure component.tsx imports ${use.specifier}; its connected index.tsx owns router and locale context.`);
    }
  }
};

const componentWorld: TreeRule = {
  codes: [DEEP_HOOK, PURE_DATA, WORLD_HOOK, WORLD_IMPORT], sides: ['fe'],
  judge(judging) {
    const { tree, report } = judging;
    const { components, hooks, transport } = tree.config.frontend;
    for (const file of feTreeOf(tree).files.values()) {
      if (under(components, file.rel) === null) continue;
      const pure = path.posix.basename(file.rel).toLowerCase() === 'component.tsx';
      for (const link of tree.from.get(file.rel) ?? []) {
        if (!link.runtime) continue;
        const isBarrel = under(hooks, link.to) !== null && /^index\.[cm]?[jt]sx?$/iu.test(path.posix.basename(link.to));
        if (!isBarrel && reaching(judging, link, rel => under(hooks, rel) !== null)) report(DEEP_HOOK, file.rel, link.at, 'Components must enter data hooks through the owning hooks barrel.');
        if (pure && reaching(judging, link, rel => under(hooks, rel) !== null || under(transport, rel) !== null)) report(PURE_DATA, file.rel, link.at, 'Pure component.tsx cannot reach hooks or API transport through an alias, relative import, package, or barrel.');
      }
      if (pure) judgePureModule(judging, file.rel, file.skeleton.uses);
    }
  },
};

const OWNERSHIP = 'FE_COMPONENT_WORLD_OWNERSHIP';
const LOWER_TIERS = new Set(['frames', 'composites', 'branches', 'leaves']);
const NAVIGATION_NAMES = new Set(['useParams', 'usePathname', 'useRouter', 'useSearchParams', 'useSelectedLayoutSegment', 'useSelectedLayoutSegments']);
const INTL_NAMES = new Set(['useLocale', 'useMessages', 'useNow', 'useTimeZone', 'useTranslations']);
const SWR_NAMES = new Set(['default', 'useSWR', 'useSWRConfig', 'useSWRImmutable', 'useSWRMutation']);

/** Whether a name of a module reads the product world: router, locale, session or data. */
const isWorldName = (specifier: string, name: string): boolean => {
  if (specifier === 'next-intl') return INTL_NAMES.has(name);
  if (specifier === 'next/navigation' || /(?:^|\/)i18n\/navigation$/u.test(specifier)) return NAVIGATION_NAMES.has(name);
  if (specifier === 'swr' || specifier === 'swr/immutable' || specifier === 'swr/mutation') return SWR_NAMES.has(name);
  return specifier === 'next-auth/react' && name === 'useSession';
};
const WORLD_MODULES = new Set(['next-intl', 'next/navigation', 'swr', 'swr/immutable', 'swr/mutation', 'next-auth/react']);

/** The layers under a block own browser interaction only: they import no hook outside `hooks/ui`, no transport and no name of the world. */
const worldOwnership: TreeRule = {
  codes: [OWNERSHIP], sides: ['fe'],
  judge(judging) {
    const { tree, report } = judging;
    const { components, hooks, transport } = tree.config.frontend;
    const isWorld = (rel: string): boolean => {
      const hookRoot = under(hooks, rel);
      return under(transport, rel) !== null || (hookRoot !== null && rel.slice(hookRoot.length + 1).split('/')[0] !== 'ui');
    };
    for (const file of feTreeOf(tree).files.values()) {
      const root = under(components, file.rel);
      const tier = root === null ? undefined : file.rel.slice(root.length + 1).split('/')[0];
      if (tier === undefined || !LOWER_TIERS.has(tier) || !/\.[cm]?tsx$/iu.test(file.rel)) continue;
      const links = tree.from.get(file.rel) ?? [];
      const named = file.skeleton.uses.filter(use => use.form === 'import' && use.runtime).flatMap(use => (use.names ?? [])
        .filter(item => !item.typeOnly && (item.name === '*' ? WORLD_MODULES.has(use.specifier) : isWorldName(use.specifier, item.name))).map(item => item.at));
      const reached = links.filter(link => link.runtime && reaching(judging, link, isWorld)).map(link => link.at);
      const [first] = [...named, ...reached].sort((a, b) => a - b);
      if (first !== undefined) report(OWNERSHIP, file.rel, first, `${tier} may own intrinsic browser interaction but cannot own product-world, navigation, locale, session or data lifecycle.`);
    }
  },
};

export const FE_COMPONENT_RULES: readonly TreeRule[] = [componentApi, componentWorld, worldOwnership];
