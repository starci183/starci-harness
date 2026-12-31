// fe-hooks.mts - where a custom hook is declared, what a file and a domain of `hooks/` hold, and who reaches for SWR's request hooks.
import path from 'node:path';
import { allowsFile } from '../../../slot/allows.mjs';
import { treeOf } from '../../../architecture/required-files.mjs';
import { byCodeUnit } from '../../../../lib/list.mjs';
import type { Judging, TreeRule } from '../../rule.mjs';
import type { SideTree } from '../../side-tree.mjs';
import { type At, type Declaration, type Skeleton } from '../../skeleton.mjs';
import { belowRoot, feTreeOf, HOOK_NAME, inSlot, isFunctionHere, isProductSource, lineStart, referencesOf, TOP, type FeFile, type FeTree } from './fe-kit.mjs';

const HOOK_LOCATION = 'FE_CUSTOM_HOOK_LOCATION';
const HOOK_MESSAGE = 'Every authored custom useX hook declaration belongs under the configured hooks root; calling built-in React hooks inside a visual is still valid.';

/** Whether a declaration is a hook by its form: a function, a value a call returns, or a name of one of those. */
const isCallable = (tree: SideTree, rel: string, declaration: Declaration, seen: ReadonlySet<Declaration> = new Set()): boolean => {
  if (declaration.is === 'function') return true;
  if (declaration.is !== 'variable') return false;
  const { value, type } = declaration;
  // `const { useRouter } = navigation` takes a hook that is declared elsewhere.
  if (declaration.of !== undefined && value?.is === 'name') return false;
  if (value?.is === 'function' || value?.is === 'call' || type?.is === 'function') return true;
  if (value?.is !== 'name') return false;
  const answer = tree.names.written(rel, value.name);
  if (answer?.rest.length !== 0 || answer.found.is !== 'declared') return false;
  const { file, declarations } = answer.found;
  return declarations.some(item => !seen.has(item) && isCallable(tree, file, item, new Set([...seen, declaration])));
};

/** The slot that owns this file names it as its `hooks` role (redux/hooks.ts, modules/toast/hooks.ts): the owner's own typed hooks. */
const isSlotHooks = (judging: Judging, fe: FeTree, rel: string): boolean => {
  const slot = fe.place(rel).slot;
  const role = slot ? judging.tree.config.hfs.slot(slot)?.roles?.['hooks'] : undefined;
  return typeof role === 'string' && path.posix.basename(rel) === role;
};

/** A `use*` function declared outside `hooks/`, by its own name or by the name the file exports it under. */
const hookLocation: TreeRule = {
  codes: [HOOK_LOCATION], sides: ['fe'],
  judge(judging) {
    const { tree, report } = judging;
    const fe = feTreeOf(tree);
    const { hooks } = tree.config.frontend;
    for (const { rel, skeleton } of fe.files.values()) {
      if (hooks.some(root => rel.startsWith(`${root}/`)) || isSlotHooks(judging, fe, rel)) continue;
      const places = new Set<At>();
      for (const item of skeleton.declarations) {
        if (HOOK_NAME.test(item.name) && isCallable(tree, rel, item)) places.add(item.at);
        if (item.is !== 'class') continue;
        for (const member of item.class.members) if (member.form === 'method' && HOOK_NAME.test(member.name ?? '')) places.add(member.at);
      }
      for (const name of tree.names.exportsOf(rel)) {
        const found = HOOK_NAME.test(name) ? tree.names.exported(rel, name) : null;
        if (found?.is !== 'declared' || found.file !== rel) continue;
        const declaration = found.declarations.find(item => isCallable(tree, rel, item));
        if (declaration) places.add(declaration.at);
      }
      for (const at of places) report(HOOK_LOCATION, rel, at, HOOK_MESSAGE);
    }
  },
};

const HOOKS_RULE = 'FE_HOOKS_ARE_HOOKS';
const FAMILY_SLOTS = ['fe.hooks.swr', 'fe.hooks.rhf', 'fe.hooks.zustand', 'fe.hooks.socketio', 'fe.hooks.effects', 'fe.hooks.reuseables'];
const SERVER_ONLY = new Set(['server-only', 'next/headers']);
const isSwrKeyName = (name: string): boolean => /^[A-Z][A-Z0-9_]*_SWR_KEY$/u.test(name);
const HOOK_FILE = /^use[A-Z0-9]\w*\.ts$/u;
const SERVER_READER = /^(?!use[A-Z0-9])[a-z][A-Za-z0-9]*\.server\.ts$/u;

/** How a file sits in `hooks/`: what is wrong with its name, and whether its exports are judged as a hook's or a shared file's. */
interface Placement { readonly stray: string | null; readonly hookFile: boolean; readonly sharedFile: boolean; readonly serverReader: boolean }
const NONE = { stray: null, hookFile: false, sharedFile: false, serverReader: false } as const;

const placementOf = (judging: Judging, fe: FeTree, file: FeFile): Placement | null => {
  // A file no slot names under a hooks domain is not a hook either.
  const near = file.slot === null ? fe.place(file.rel) : null;
  if (near?.status === 'no-slot' && near.nearest?.slot === 'fe.hooks') return { ...NONE, stray: 'This file is in `hooks/` but is not a React hook. Hooks are `use<Name>.ts`.' };
  const base = path.posix.basename(file.rel);
  if (inSlot(file, ...FAMILY_SLOTS)) {
    const verdict = allowsFile(judging.tree.config.hfs, file.rel);
    if (verdict === null || verdict.allowed) return { ...NONE, hookFile: !file.role && HOOK_FILE.test(base) };
    return { ...NONE, stray: /\/api\/(?:sse|graphql)\/subscriptions\//u.test(file.rel)
      ? `\`${base}\` is not a file \`${file.slot}\` names in a subscriptions folder. A stream or GraphQL subscription hook is \`useSubscribe<X>Swr.ts\`, one hook per file, exporting at most its \`SUBSCRIBE_<X>_SWR_KEY\`.`
      : `\`${base}\` is not a file \`${file.slot}\` names. This family holds \`${verdict.allows.join('`, `')}\`.` };
  }
  if (!inSlot(file, 'fe.hooks')) return null;
  if (file.rel === file.root) return { ...NONE, stray: 'A file directly in `hooks/`. Hooks live in a family folder or in `hooks/<domain>/use<Name>.ts`.' };
  const inDomain = file.rel === `${file.root}/${base}`;
  const sharedFile = inDomain && file.role === 'shared';
  const hookFile = HOOK_FILE.test(base);
  const serverReader = SERVER_READER.test(belowRoot(file));
  const stray = !hookFile && !sharedFile && !(inDomain && file.role === 'entry') && !serverReader
    ? `\`${base}\` is in \`hooks/\` but is not a React hook. Hooks are \`use<Name>.ts\`; the domain's non-hook helpers go in \`<domain>.shared.ts\`; a guest read for a page's head or preview image goes in \`<name>.server.ts\`.`
    : null;
  return { stray, hookFile, sharedFile, serverReader };
};

/** One name a file exports: where its statement stands, and the declaration behind it when the file declares it. */
interface Entry { readonly at: At; readonly name: string; readonly local: Declaration | null; readonly isDefault: boolean }

const entriesOf = (skeleton: Skeleton): readonly Entry[] => {
  const entries: Entry[] = [];
  const declared = (name: string): Declaration | null => skeleton.declarations.find(item => item.name === name) ?? null;
  for (const item of skeleton.declarations) {
    if (item.exported === undefined) continue;
    const isDefault = item.exported === 'default';
    if (item.is === 'function') entries.push({ at: item.at, name: item.name, local: item, isDefault });
    else if (isDefault && item.is === 'class') entries.push({ at: item.at, name: item.name, local: item, isDefault });
    else if (item.is === 'variable') entries.push({ at: lineStart(item.at), name: item.name, local: item, isDefault });
  }
  for (const item of skeleton.lists ?? []) if (!item.typeOnly) entries.push({ at: lineStart(item.at), name: item.as, local: declared(item.name), isDefault: item.as === 'default' });
  for (const use of skeleton.uses) {
    if (use.form !== 'export' || !use.runtime) continue;
    if (!use.names) entries.push({ at: use.from, name: '*', local: null, isDefault: false });
    else for (const item of use.names) if (!item.typeOnly) entries.push({ at: use.from, name: item.as, local: null, isDefault: item.as === 'default' });
  }
  if (skeleton.gives) entries.push({ at: skeleton.gives.at, name: 'default', local: null, isDefault: true });
  return entries;
};

const judgeHookFile = (judging: Judging, file: FeFile): void => {
  const say = (at: At, message: string): void => judging.report(HOOKS_RULE, file.rel, at, message);
  const entries = entriesOf(file.skeleton);
  const hooks = entries.filter(entry => !entry.isDefault && HOOK_NAME.test(entry.name));
  const defaults = entries.filter(entry => entry.isDefault);
  for (const entry of defaults) say(entry.at, 'Export the hook as a named use* function. A default export does not identify the hook this file owns.');
  for (const entry of entries) {
    if (!entry.isDefault && !HOOK_NAME.test(entry.name) && !isSwrKeyName(entry.name)) say(entry.at, `\`${entry.name}\` is exported from a hook file but is not a hook. A hook file exports the hook and at most its SWR key; a helper belongs in \`<domain>.shared.ts\`.`);
  }
  if (hooks.length === 0 && defaults.length === 0) say(TOP, 'A hook file exports exactly one named use* function that calls a hook. Non-hook helpers belong in the domain\'s shared helper file.');
  if (hooks[1]) say(hooks[1].at, `This file exports ${hooks.length} hooks. One hook per file keeps a hook findable by its name.`);
  for (const entry of hooks) {
    if (entry.local === null || !isFunctionHere(file.skeleton, entry.local)) say(entry.at, `\`${entry.name}\` must be a function that calls a real hook: a React, Redux or SWR hook, a listed library hook or a hook of the app's own \`hooks/\` folders.`);
  }
};

const hooksMold: TreeRule = {
  codes: [HOOKS_RULE], sides: ['fe'],
  judge(judging) {
    const fe = feTreeOf(judging.tree);
    for (const file of fe.sources) {
      const judged = placementOf(judging, fe, file);
      if (judged === null) continue;
      if (judged.stray !== null) judging.report(HOOKS_RULE, file.rel, TOP, judged.stray);
      for (const use of referencesOf(file.skeleton)) {
        if (use.form !== 'import' || !SERVER_ONLY.has(use.specifier) || (judged.serverReader && use.specifier === 'server-only')) continue;
        judging.report(HOOKS_RULE, file.rel, use.from, `\`${use.specifier}\` marks server-only code, which is not a hook. The front end reads its back end through the operations of \`modules/api\`, wrapped by the SWR hooks of \`hooks/swr/\`.`);
      }
      if (judged.stray !== null) continue;
      if (judged.sharedFile) {
        for (const entry of entriesOf(file.skeleton)) if (HOOK_NAME.test(entry.name)) judging.report(HOOKS_RULE, file.rel, entry.at, `\`${entry.name}\` is a hook exported from the shared helper file. Give it its own \`use<Name>.ts\`.`);
      } else if (judged.hookFile) judgeHookFile(judging, file);
    }
  },
};

const SHARED = /\.shared\.[cm]?tsx?$/u;
const stemOf = (rel: string): string => path.posix.basename(rel).replace(/\.[cm]?tsx?$/u, '');

/** A hooks domain has one shared file, named after it. */
const judgeSharedFiles = ({ tree, report }: Judging, fe: FeTree): void => {
  const byDomain = new Map<string, string[]>();
  for (const rel of [...treeOf(tree.config.root).files].sort(byCodeUnit)) {
    const { slot, root } = fe.place(rel);
    if (slot !== 'fe.hooks' || !root || /\.spec\.[cm]?tsx?$/u.test(rel) || !SHARED.test(rel)) continue;
    const list = byDomain.get(root);
    if (list) list.push(rel); else byDomain.set(root, [rel]);
  }
  for (const [root, list] of byDomain) {
    const domain = path.posix.basename(root);
    const isOwn = (rel: string): boolean => stemOf(rel) === `${domain}.shared` && path.posix.dirname(rel) === root;
    for (const rel of list.filter(item => !isOwn(item))) report(HOOKS_RULE, rel, TOP, `${rel} is a shared file that is not ${root}/${domain}.shared.ts; a hooks domain has one shared file for its non-hook helpers, named after the domain. Move the helpers into it.`);
    for (const rel of list.filter(isOwn).slice(1)) report(HOOKS_RULE, rel, TOP, `${rel} is a second shared file of hooks domain ${domain}; a domain has exactly one, ${domain}.shared.ts. Merge the helpers into it.`);
  }
};

/** A helper two files of a domain declare is copied instead of shared. */
const judgeCopiedHelpers = ({ report }: Judging, fe: FeTree): void => {
  const domains = new Map<string, Map<string, { rel: string; at: At }[]>>();
  for (const file of fe.files.values()) {
    if (file.slot !== 'fe.hooks') continue;
    for (const item of file.skeleton.declarations) {
      const isHelper = item.is === 'function' || (item.is === 'variable' && item.value?.is === 'function');
      if (!isHelper || HOOK_NAME.test(item.name) || item.name === 'default') continue;
      const byName = domains.get(file.root) ?? new Map<string, { rel: string; at: At }[]>();
      domains.set(file.root, byName);
      byName.set(item.name, [...byName.get(item.name) ?? [], { rel: file.rel, at: item.at }]);
    }
  }
  for (const [root, byName] of domains) {
    const domain = path.posix.basename(root);
    for (const [name, list] of byName) {
      for (const item of list.slice(1)) {
        const others = list.map(entry => entry.rel).filter(rel => rel !== item.rel).sort(byCodeUnit);
        report(HOOKS_RULE, item.rel, item.at, `${name} is declared again in hooks domain ${domain} (also in ${others.join(', ')}); a helper the hooks share is written once, in ${domain}.shared.ts.`);
      }
    }
  }
};

const hooksAreHooks: TreeRule = {
  codes: [HOOKS_RULE], sides: ['fe'],
  judge(judging) {
    const fe = feTreeOf(judging.tree);
    judgeSharedFiles(judging, fe);
    judgeCopiedHelpers(judging, fe);
  },
};

const SWR_RULE = 'FE_SWR_OUTSIDE_FAMILY';
/** Cache providers and revalidation may be used anywhere; only the request hooks are owned. */
const isRequestHook = (name: string): boolean => /^useSWR(?:Immutable|Infinite|Mutation|Subscription)?$/u.test(name) || name === 'default';
const SWR_MESSAGE = 'SWR request hooks belong in hooks/swr/. Call the operation\'s wrapper hook here; cache providers and revalidation remain available to consumers.';

/** Whether a reference to `swr` can reach a request hook. A namespace import can, so it counts whatever is read from it. */
const reachesRequestHook = (use: Skeleton['uses'][number]): boolean => {
  if (use.form === 'import') return use.names?.some(item => !item.typeOnly && (item.name === '*' || isRequestHook(item.name))) === true;
  if (use.form === 'export') return !use.names || use.names.some(item => !item.typeOnly && (item.name === '*' || isRequestHook(item.name)));
  return true;
};

const swrOwner: TreeRule = {
  codes: [SWR_RULE], sides: ['fe'],
  judge({ tree, report }) {
    for (const file of feTreeOf(tree).sources) {
      if (!isProductSource(file)) continue;
      if (file.slot === 'fe.hooks.swr' && !file.role && allowsFile(tree.config.hfs, file.rel)?.allowed === true) continue;
      for (const use of referencesOf(file.skeleton)) {
        const isSwr = use.specifier === 'swr' || use.specifier.startsWith('swr/');
        if (isSwr && use.runtime && reachesRequestHook(use)) report(SWR_RULE, file.rel, use.from, SWR_MESSAGE);
      }
    }
  },
};

export const FE_HOOK_RULES: readonly TreeRule[] = [hookLocation, hooksMold, hooksAreHooks, swrOwner];
