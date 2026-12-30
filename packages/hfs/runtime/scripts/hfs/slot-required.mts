// slot-required.mts - what a scope (the app root or one side) must contain, without walking it: the files an instance of a slot
// requires, and the paths and minimum instance counts of every required slot. A scope is the one slots.mts builds.
import path from 'node:path';
import { braceVariants } from '../lib/glob.mjs';
import { classifyIn, slotEnabled } from './slot-classify.mjs';
import { fillVars, varsOf } from './slot-match.mjs';
import { SIGN_UP_FACTS, signUpFactHolds } from './sign-up.mjs';
import type { Bindings } from './slot-match.mjs';
import type { Scope } from './slot-classify.mjs';
import type { RepoView, RequiredMinimum, RequiredPath, RequiredPaths } from './slots.mjs';
import type { Slot } from './manifest-shape.mjs';

/** The locale boundaries a route group directly under `[locale]` may hold instead of the segment itself (`[locale]/(pages)/loading.tsx`). */
const LOCALE_BOUNDARY = /(?:^|\/)src\/app\/\[locale\]\/(?:loading|error)\.tsx$/u;
const LOCALE_GROUP_BOUNDARY = /^\([A-Za-z0-9_-]+\)\/(?:loading|error)\.tsx$/u;

/**
 * The locale `loading.tsx` or `error.tsx` of a Next app is also held by a route group directly under `[locale]`
 * (`[locale]/(pages)/loading.tsx`): a loading boundary at `[locale]` itself wraps the `[...rest]` catch-all, so an unknown path
 * streams a 200 before `notFound()` can answer 404. The group keeps the boundary around the pages and leaves the catch-all and
 * the locale `not-found.tsx` outside it.
 */
function groupedBoundaryHeld(slotId: string, target: string, files: Iterable<string>): boolean {
  if (slotId !== 'fe.app.next' || !LOCALE_BOUNDARY.test(target)) return false;
  const directory = `${path.posix.dirname(target)}/`;
  const name = path.posix.basename(target);
  for (const file of files) {
    if (!file.startsWith(directory)) continue;
    const rest = file.slice(directory.length);
    if (LOCALE_GROUP_BOUNDARY.test(rest) && rest.endsWith(`/${name}`)) return true;
  }
  return false;
}

/** The record of a folder and its sample data (contexts/media/shape/record.yaml). */
const SHAPE_FILES = new Set(['shape.yaml', 'shape.json']);
/** The front-end owners a record stands in; their records are committed before their code (contexts/media/shape/when-written.yaml). */
const RECORDED_SLOTS = new Set(['fe.components', 'fe.feature']);

/** Whether the folder of `target` holds its record and nothing else yet. */
function onlyRecorded(slotId: string, target: string, files: Iterable<string>): boolean {
  if (!RECORDED_SLOTS.has(slotId)) return false;
  const prefix = `${path.posix.dirname(target)}/`;
  let recorded = false;
  for (const file of files) {
    if (!file.startsWith(prefix)) continue;
    if (!SHAPE_FILES.has(file.slice(prefix.length))) return false;
    recorded = true;
  }
  return recorded;
}

/** A populated fe.modules instance needs its index.ts only when it contains TypeScript, including nested files; a locale boundary may live in a route group. */
export function requiredFileApplies(slotId: string, target: string, files: Iterable<string>): boolean {
  if (groupedBoundaryHeld(slotId, target, files) || onlyRecorded(slotId, target, files)) return false;
  if (!/^fe\.modules(?:\.|$)/u.test(slotId) || path.posix.basename(target) !== 'index.ts') return true;
  const prefix = `${path.posix.dirname(target)}/`;
  let populated = false;
  for (const file of files) {
    if (!file.startsWith(prefix)) continue;
    populated = true;
    if (/\.tsx?$/u.test(file)) return true;
  }
  return !populated;
}

/** One `requires` entry of a slot placed under `root`: a leading / makes it repository-relative, the variables are filled from `bindings`. */
function requiredEntry(entry: string, bindings: Bindings, root: string): string {
  const rooted = entry.startsWith('/');
  const filled = fillVars(rooted ? entry.slice(1) : entry, bindings);
  return rooted || !root || root === '.' ? filled : `${root}/${filled}`;
}

/** The files and directories the instance holding `p` must contain (directories end with /); {path} entries are repo-relative. */
export function requiredFilesIn(scope: Scope, input: string): string[] {
  const c = classifyIn(scope, input);
  if (!c.slot) return [];
  const slot = scope.byId.get(c.slot) as Slot;
  return (slot.requires ?? []).map((entry) => requiredEntry(entry, c.bindings, c.root));
}

function growBindings(combos: Bindings[], name: string, values: string[]): void {
  const next: Bindings[] = [];
  for (const combo of combos) {
    for (const value of values) next.push({ ...combo, [name]: value });
  }
  combos.splice(0, combos.length, ...next);
}

const expandApps = (repo: RepoView, slot: Slot) => repo.apps.filter((a) => (slot.appKind === undefined || a.kind === slot.appKind) && !(slot.exceptAppKinds ?? []).includes(a.kind));

function appendRequiredVariantPaths(repo: RepoView, slot: Slot, variant: string, paths: RequiredPath[]): void {
  const names = [...new Set(varsOf(variant))];
  const fixed = { ...slot.requiredInstances };
  const open = names.filter((name) => name !== 'app' && !(name in fixed));
  if (open.length) return;
  const combos: Bindings[] = [{}];
  if (names.includes('app')) growBindings(combos, 'app', expandApps(repo, slot).map((app) => app.name));
  for (const [name, values] of Object.entries(fixed)) growBindings(combos, name, values);
  const isInstance = names.length > 0;
  for (const bindings of combos) {
    const target = fillVars(variant, bindings);
    paths.push({ slot: slot.id, path: target, via: isInstance ? 'instance' : 'slot' });
    const root = target.endsWith('/') ? target.slice(0, -1) : path.posix.dirname(target);
    for (const entry of slot.requires ?? []) paths.push({ slot: slot.id, path: requiredEntry(entry, bindings, root), via: 'requires' });
  }
}

function appendRequiredSlotPaths(scope: Scope, slot: Slot, paths: RequiredPath[], minimums: RequiredMinimum[]): void {
  if (slot.presence !== 'required' || !slotEnabled(scope, slot)) return;
  if (slot.requiredWhen === 'connections' && !scope.repo.connections.length) return;
  if (slot.requiredWhen !== undefined && Object.hasOwn(SIGN_UP_FACTS, slot.requiredWhen) && !signUpFactHolds(slot.requiredWhen, scope.repo)) return;
  if (slot.minInstances) minimums.push({ slot: slot.id, min: slot.minInstances, ...(slot.appKind ? { appKind: slot.appKind } : {}) });
  for (const variant of braceVariants(slot.path)) appendRequiredVariantPaths(scope.repo, slot, variant, paths);
}

function uniqueRequiredPaths(paths: RequiredPath[]): RequiredPath[] {
  const seen = new Set();
  return paths.filter((entry) => {
    const key = `${entry.slot}|${entry.path}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * What the repository must contain, without walking it: {paths: [{slot, path, via}], minimums: [{slot, min}]}.
 * via is slot (a fixed path), instance (a requiredInstances or app-kind root) or requires (a file an instance needs).
 */
export function requiredPathsIn(scope: Scope): RequiredPaths {
  const paths: RequiredPath[] = [];
  const minimums: RequiredMinimum[] = [];
  for (const slot of scope.slots) appendRequiredSlotPaths(scope, slot, paths, minimums);
  return { paths: uniqueRequiredPaths(paths), minimums };
}
