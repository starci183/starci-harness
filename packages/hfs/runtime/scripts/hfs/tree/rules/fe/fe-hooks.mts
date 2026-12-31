// fe-hooks.mts - where a custom hook is declared, what a hook file and a domain of `hooks/` hold, and who reaches for SWR's request hooks.
// Which files lie in a folder of `hooks/` is the slot manifest's (FE_SLOT_FILE_ROLE).
import path from 'node:path';
import { allowsFile } from '../../../slot/allows.mjs';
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

/** How the exports of a file of `hooks/` are judged: as a hook's, as a shared file's, or neither. */
interface Placement { readonly hookFile: boolean; readonly sharedFile: boolean; readonly serverReader: boolean }

const placementOf = (judging: Judging, file: FeFile): Placement | null => {
  const base = path.posix.basename(file.rel);
  if (inSlot(file, ...FAMILY_SLOTS)) {
    const allowed = allowsFile(judging.tree.config.hfs, file.rel)?.allowed !== false;
    return { hookFile: allowed && !file.role && HOOK_FILE.test(base), sharedFile: false, serverReader: false };
  }
  if (!inSlot(file, 'fe.hooks')) return null;
  const inFolder = file.rel !== file.root;
  return {
    hookFile: inFolder && HOOK_FILE.test(base),
    sharedFile: file.rel === `${file.root}/${base}` && file.role === 'shared',
    serverReader: SERVER_READER.test(belowRoot(file)),
  };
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
      const judged = placementOf(judging, file);
      if (judged === null) continue;
      for (const use of referencesOf(file.skeleton)) {
        if (use.form !== 'import' || !SERVER_ONLY.has(use.specifier) || (judged.serverReader && use.specifier === 'server-only')) continue;
        judging.report(HOOKS_RULE, file.rel, use.from, `\`${use.specifier}\` marks server-only code, which is not a hook. The front end reads its back end through the operations of \`modules/api\`, wrapped by the SWR hooks of \`hooks/swr/\`.`);
      }
      if (judged.sharedFile) {
        for (const entry of entriesOf(file.skeleton)) if (HOOK_NAME.test(entry.name)) judging.report(HOOKS_RULE, file.rel, entry.at, `\`${entry.name}\` is a hook exported from the shared helper file. Give it its own \`use<Name>.ts\`.`);
      } else if (judged.hookFile) judgeHookFile(judging, file);
    }
  },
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
    judgeCopiedHelpers(judging, feTreeOf(judging.tree));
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
