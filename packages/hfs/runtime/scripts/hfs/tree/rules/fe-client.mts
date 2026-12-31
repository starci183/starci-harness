// fe-client.mts - the line between client and server: where `'use client'` may stand, what a client module may reach, which module
// says it is server-only, and what a server-safe package entry may pull in.
import { builtinModules } from 'node:module';
import { ENTRIES_FOLDER, entryNameOfFile } from '../../architecture/package-entries.mjs';
import type { Judging, TreeRule } from '../rule.mjs';
import type { Link } from '../leads.mjs';
import { placeOf, type At, type Declaration, type Skeleton, type Use } from '../skeleton.mjs';
import { feTreeOf, HOOK_NAME, inSlot, isClient, referencesOf, type FeFile } from './fe-kit.mjs';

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

const CLIENT_IMPORT = 'FE_CLIENT_SERVER_IMPORT';
const clientImport: TreeRule = {
  codes: [CLIENT_IMPORT], sides: ['fe'],
  judge({ tree, report }) {
    for (const file of feTreeOf(tree).sources) {
      if (!isClient(file.skeleton)) continue;
      for (const use of referencesOf(file.skeleton)) {
        if (use.form !== 'import' || !use.runtime) continue;
        const what = use.specifier === 'server-only' ? '`server-only`' : serverApiReason(use.specifier);
        if (what) report(CLIENT_IMPORT, file.rel, use.from, `This client component imports ${what}, which exists only on the server. Read the data through an SWR hook of \`hooks/swr\` over an operation of \`modules/api\`, and keep request-scoped server APIs in server components.`);
      }
    }
  },
};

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

/** The shortest chain that reached a module and the place of the first hop out of the entry. */
interface Chain { readonly chain: readonly string[]; readonly first: At | null }

/** Walks the runtime imports from an entry, the entry included; `stop` ends a branch. */
const walk = (from: ReadonlyMap<string, readonly Link[]>, entry: string, visit: (rel: string, state: Chain) => void, stop: (rel: string) => boolean): void => {
  const seen = new Map<string, Chain>([[entry, { chain: [entry], first: null }]]);
  const queue = [entry];
  for (const rel of queue) {
    const state = seen.get(rel);
    if (state === undefined || stop(rel)) continue;
    visit(rel, state);
    for (const link of from.get(rel) ?? []) {
      if (!link.runtime || seen.has(link.to)) continue;
      seen.set(link.to, { chain: [...state.chain, link.to], first: state.first ?? link.at });
      queue.push(link.to);
    }
  }
};

const REACHES_SERVER = 'FE_CLIENT_REACHES_SERVER';
const SERVER_MODULES = new Set(['server-only', 'next/headers', 'next/server', 'next-intl/server']);
const BUILTIN_NAMES = new Set(builtinModules.map(name => name.replace(/^node:/u, '').split('/')[0] ?? ''));
const isServerSpecifier = (specifier: string): boolean => SERVER_MODULES.has(specifier) || specifier.startsWith('node:') || BUILTIN_NAMES.has(specifier.split('/')[0] ?? '');
/** The imports that reach the client bundle and name a server-only surface. */
const serverImports = (skeleton: Skeleton): readonly Use[] => skeleton.uses.filter(use => isServerSpecifier(use.specifier)
  && (use.form === 'dynamic' || use.form === 'require' || ((use.form === 'import' || use.form === 'export') && use.runtime)));

const clientReachesServer: TreeRule = {
  codes: [REACHES_SERVER], sides: ['fe'],
  judge({ tree, report }) {
    const { files } = feTreeOf(tree);
    for (const entry of [...files.values()].filter(file => isClient(file.skeleton)).map(file => file.rel).sort((a, b) => a.localeCompare(b))) {
      walk(tree.from, entry, (rel, state) => {
        const skeleton = files.get(rel)?.skeleton;
        for (const use of skeleton ? serverImports(skeleton) : []) {
          report(REACHES_SERVER, entry, state.first ?? use.from, `${entry} is a client module ("use client") and reaches ${use.specifier} through ${[...state.chain, use.specifier].join(' -> ')}; a server-only surface never enters the client bundle. Read on the server and pass the value down, or move the import out of the client graph.`);
        }
      }, () => false);
    }
  },
};

const ENTRY_RULE = 'FE_ENTRY_REACHES_CLIENT';
/** A PascalCase name with a lower-case letter: a component, never a constant (`ICON_SIZES`) or a function. */
const COMPONENT_NAME = /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/u;
const isHookImport = (name: string): boolean => HOOK_NAME.test(name) || name === 'createContext';

/** Whether an export of a module is plainly no component: a value a Server Component would get as a client reference. */
const isPlainValue = (rel: string, declaration: Declaration): boolean => {
  if (declaration.is === 'interface' || declaration.is === 'type') return false;
  if (declaration.is === 'enum') return true;
  if (COMPONENT_NAME.test(declaration.name)) return declaration.is === 'variable' && !['function', 'call', 'name', 'class', undefined].includes(declaration.value?.is);
  // A function of a `.tsx` file may draw, which only its body says.
  const isCallable = declaration.is === 'function' || (declaration.is === 'variable' && ['function', 'call', 'name'].includes(declaration.value?.is ?? ''));
  return !(isCallable && rel.endsWith('x'));
};

/** What makes a module reached without a boundary unsafe on the server: the first hook or client value its imports and re-exports name. */
const offensesOf = ({ tree }: Judging, rel: string, skeleton: Skeleton): readonly { readonly at: At; readonly what: string }[] => {
  const found: { at: At; what: string }[] = [];
  const isBoundary = (to: string): boolean => { const file = tree.files.get(to); return file !== undefined && isClient(file.skeleton); };
  for (const use of skeleton.uses) {
    if (use.form === 'import') {
      for (const item of use.names ?? []) {
        if (item.typeOnly || !use.runtime) continue;
        const names = item.name === '*' ? use.members ?? [] : [item.name === 'default' ? item.as : item.name];
        const hook = names.find(isHookImport);
        if (hook !== undefined) found.push({ at: item.at, what: `calls ${hook}` });
      }
      continue;
    }
    if (use.form !== 'export' || !use.runtime) continue;
    for (const item of use.names ?? []) if (!item.typeOnly && HOOK_NAME.test(item.as)) found.push({ at: item.at, what: `re-exports the hook ${item.as}` });
    const to = (tree.from.get(rel) ?? []).find(link => link.specifier === use.specifier)?.to;
    if (to === undefined || !isBoundary(to)) continue;
    const names = use.names?.filter(item => !item.typeOnly && !HOOK_NAME.test(item.as)) ?? tree.names.exportsOf(to).filter(name => name !== 'default').map(name => ({ name, as: name, at: use.from }));
    const refused = names.find((item) => {
      const origin = tree.names.exported(to, item.name);
      return origin?.is === 'declared' && origin.declarations.some(declaration => isPlainValue(origin.file, declaration));
    });
    if (refused) found.push({ at: use.names ? refused.at : use.from, what: `re-exports ${refused.name}, a non-component value of the "use client" module ${to}; a Server Component that calls it gets a client reference` });
  }
  for (const item of skeleton.lists ?? []) if (!item.typeOnly && HOOK_NAME.test(item.as)) found.push({ at: item.at, what: `re-exports the hook ${item.as}` });
  return found.sort((a, b) => a.at - b.at);
};

const serverSafeEntry: TreeRule = {
  codes: [ENTRY_RULE], sides: ['fe'],
  judge(judging) {
    const { tree, report } = judging;
    const isEntry = (rel: string): boolean => {
      const file = tree.files.get(rel);
      if (file?.tier !== 'package' || file.owner === null || !rel.startsWith(`${file.owner.root}/src/`)) return false;
      return entryNameOfFile(rel.slice(`${file.owner.root}/src/`.length)) !== null;
    };
    const boundary = (rel: string): boolean => { const file = tree.files.get(rel); return file !== undefined && isClient(file.skeleton); };
    for (const entry of [...tree.files.keys()].filter(isEntry).sort((a, b) => a.localeCompare(b))) {
      walk(tree.from, entry, (rel, state) => {
        const file = tree.files.get(rel);
        const offense = file ? offensesOf(judging, rel, file.skeleton)[0] : undefined;
        if (!offense) return;
        report(ENTRY_RULE, entry, state.first ?? offense.at, `${entry} is a server-safe entry (src/${ENTRIES_FOLDER}/<name>.ts) and reaches ${rel}, which ${offense.what}, through ${state.chain.join(' -> ')}; a Server Component that imports this entry would pull client code into the server graph. Re-export only plain functions, constants, types, server-renderable components and the components of "use client" modules, and leave the hook-using names to the root barrel (contexts/code/fe.md).`);
      }, boundary);
    }
  },
};

export const FE_CLIENT_RULES: readonly TreeRule[] = [clientMark, clientImport, serverMark, clientReachesServer, serverSafeEntry];
