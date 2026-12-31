// fe-client.mts - where `'use client'` may stand, and which module says at its top that it is server-only.
import type { Judging, TreeRule } from '../../rule.mjs';
import { placeOf, type Skeleton } from '../../skeleton.mjs';
import { feTreeOf, inSlot, isClient, referencesOf, type FeFile } from './fe-kit.mjs';

const CLIENT_MARK = 'FE_CLIENT_BOUNDARY';
const FRAMEWORK_CLIENT_ROLES = new Set<string | null>(['error', 'global-error', 'providers']);

/** Where the directive is a legitimate boundary: an error boundary or providers wrapper, an interactive unit, or client state. */
const isBoundaryPlace = (file: FeFile): boolean => {
  if (file.slot === 'fe.route' && FRAMEWORK_CLIENT_ROLES.has(file.role)) return true;
  if (file.slot === 'fe.components') return file.kind === 'leaves' || (file.kind === 'blocks' && file.role === 'entry');
  if (file.slot === 'fe.feature' && file.kind === 'overlays' && file.role === 'entry') return true;
  if (file.slot === 'fe.package.ui' && (file.kind === 'branches' || file.kind === 'leaves')) return true;
  return (file.slot === 'fe.components.providers' && file.role === 'entry') || file.tier === 'hooks' || inSlot(file, 'fe.redux', 'fe.modules.toast');
};

/** The slot a file fills in the route tree, when it fills one. */
const routeFill = (file: FeFile): string | null => {
  if (file.slot === 'fe.route' && file.role !== null) return file.role;
  if (file.slot === 'fe.feature' && file.kind === 'pages') return 'page owner';
  if (file.slot === 'fe.feature' && file.kind === 'layouts') return 'layout owner';
  return null;
};

const clientMark: TreeRule = {
  codes: [CLIENT_MARK], sides: ['fe'],
  judge({ tree, report }) {
    for (const file of feTreeOf(tree).sources) {
      if (isBoundaryPlace(file) || !isClient(file.skeleton)) continue;
      const slot = routeFill(file);
      report(CLIENT_MARK, file.rel, file.skeleton.start, slot
        ? `\`"use client"\` on a ${slot}. Routes, pages and layouts are server components: keep the ${slot} a server component that renders a client component, and put the directive on that block's \`index.tsx\`; context providers go in the route tree's \`providers.tsx\`.`
        : '`"use client"` here is not at an interaction boundary. The directive belongs on the `index.tsx` of the interactive block or overlay, on a leaf, on `error.tsx`/`global-error.tsx`, on the route tree\'s `providers.tsx`, or on the client state of the stack (`components/providers/<name>/index.tsx`, `hooks/`, `redux/`, `modules/toast/`).');
    }
  },
};

const NODE_BUILTINS = /^(?:node:.+|fs|fs\/promises|path|os|net|tls|http|https|http2|child_process|cluster|crypto|stream|zlib|dns|worker_threads)$/u;
/** A server API: the request-scoped Next APIs, the server half of next-intl, a Node built-in. */
const serverApiReason = (source: string): string | null => (source === 'next/headers' || source === 'next/server' || source === 'next-intl/server' || NODE_BUILTINS.test(source) ? `\`${source}\`` : null);

/** Whether `import "server-only"` is the first statement after the directives. */
const isMarked = (skeleton: Skeleton): boolean => {
  const first = skeleton.uses[0];
  if (first?.form !== 'import' || first.specifier !== 'server-only' || first.names) return false;
  return skeleton.declarations.every(item => placeOf(item.at).line > placeOf(first.from).line);
};

const SERVER_MARK = 'FE_SERVER_ONLY_MARK';
const isMarkedTarget = ({ tree }: Judging, rel: string, specifier: string): boolean => {
  const to = tree.lead(rel, specifier);
  if (to === null || /\.d\.[cm]?ts$/u.test(to)) return false;
  const skeleton = (tree.files.get(to) ?? tree.sources.get(to))?.skeleton ?? tree.beside.get(to);
  return skeleton !== undefined && isMarked(skeleton);
};

/** Components and surfaces are judged by where client code reaches them, not by a marker; route files are server by construction. */
const serverMark: TreeRule = {
  codes: [SERVER_MARK], sides: ['fe'],
  judge(judging) {
    for (const file of feTreeOf(judging.tree).sources) {
      if (file.slot === null || file.tier === 'route' || file.tier === 'components' || file.tier === 'feature') continue;
      if (isClient(file.skeleton) || isMarked(file.skeleton)) continue;
      for (const use of referencesOf(file.skeleton)) {
        if ((use.form !== 'import' && use.form !== 'export') || !use.runtime || use.specifier === 'server-only') continue;
        const what = serverApiReason(use.specifier) ?? (isMarkedTarget(judging, file.rel, use.specifier) ? `\`${use.specifier}\` (a module that is itself server-only)` : null);
        if (what) judging.report(SERVER_MARK, file.rel, use.from, `This module imports ${what}, which exists only on the server, but it does not start with \`import "server-only"\`. Without the marker nothing stops a client component from importing it. Make \`import "server-only"\` the first statement of the file.`);
      }
    }
  },
};

export const FE_CLIENT_RULES: readonly TreeRule[] = [clientMark, serverMark];
