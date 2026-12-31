// composed.mts - every capability and feature is part of an app, and every page feature is mounted by a route: imports that stay at run time lead to it.
import { byCodeUnit } from '../../../lib/list.mjs';
import type { Link } from '../leads.mjs';
import { reachedFrom } from '../reach.mjs';
import type { SideTree } from '../side-tree.mjs';
import type { TreeRule } from '../rule.mjs';

const CAPABILITY_SLOTS: ReadonlySet<string> = new Set(['be.domain', 'be.integrations', 'be.platform', 'be.platform.logging']);
const TEST_FILE = /(?:\.(?:spec|test|stories|e2e-spec)\.[cm]?[jt]sx?$)|(?:(?:^|\/)__tests__\/)/u;
const TRANSPORT_MODULE = /^src\/features\/.*\/transport\/[^/]+\/[^/]+\.module\.[cm]?[jt]sx?$/u;
const isRuntime = (link: Link): boolean => link.runtime;

interface Unit { readonly slot: string; readonly root: string; readonly files: string[] }
const unitsOf = (tree: SideTree): readonly Unit[] => {
  const units = new Map<string, Unit>();
  for (const { rel, owner } of tree.files.values()) {
    if (!owner) continue;
    const key = `${owner.slot}:${owner.root}`;
    const known = units.get(key);
    if (known) known.files.push(rel); else units.set(key, { slot: owner.slot, root: owner.root, files: [rel] });
  }
  return [...units].sort(([a], [b]) => a.localeCompare(b)).map(([, unit]) => unit);
};

/** The file a finding about an owner stands on: its entry, else its first file. */
const entryOf = ({ root, files }: Unit): string => files.find(rel => rel.startsWith(`${root}/`) && /^index\.[jt]sx?$/u.test(rel.slice(root.length + 1))) ?? [...files].sort(byCodeUnit)[0] ?? root;

export const COMPOSED_RULES: readonly TreeRule[] = [
  {
    codes: ['BE_FEATURE_NOT_COMPOSED'], sides: ['be'],
    judge({ tree, report }) {
      const units = unitsOf(tree);
      const apps = units.filter(unit => unit.slot.startsWith('be.app.'));
      if (apps.length === 0) return;
      const roots = [...new Set(apps.map(unit => unit.root))].sort(byCodeUnit).join(', ');
      const reached = reachedFrom(tree, apps.flatMap(unit => unit.files.filter(rel => !TEST_FILE.test(rel))), isRuntime);
      for (const unit of units) {
        const isFeature = unit.slot === 'be.feature';
        if ((!isFeature && !CAPABILITY_SLOTS.has(unit.slot)) || unit.files.some(rel => reached.has(rel))) continue;
        report('BE_FEATURE_NOT_COMPOSED', entryOf(unit), null, `${isFeature ? 'Feature' : 'Module'} ${unit.root} is not composed into any app: no runtime import path leads from ${roots} to it (a type-only import composes nothing), so it is dead code that no process serves.`);
      }
      // A feature that is part of an app does not bring its other doors with it.
      for (const { rel, owner } of tree.files.values()) {
        if (!owner || TEST_FILE.test(rel) || !TRANSPORT_MODULE.test(rel) || reached.has(rel)) continue;
        report('BE_FEATURE_NOT_COMPOSED', rel, null, `Transport module ${rel} is not composed into any app: no runtime import path leads from ${roots} to it (a type-only import composes nothing).`);
      }
    },
  },
  {
    codes: ['FE_OWNER_REACHABLE'], sides: ['fe'],
    judge({ tree, report }) {
      const reached = new Map<string, ReadonlySet<string>>();
      const reachedOf = (app: string): ReadonlySet<string> => {
        let known = reached.get(app);
        if (!known) reached.set(app, known = reachedFrom(tree, [...tree.files.values()].filter(file => file.slot === 'fe.route' && file.rel.startsWith(`apps/${app}/src/app/`)).map(file => file.rel), isRuntime));
        return known;
      };
      for (const unit of unitsOf(tree)) {
        const app = /^apps\/([^/]+)\//u.exec(unit.root)?.[1] ?? '';
        if (unit.slot !== 'fe.feature' || unit.files.some(rel => reachedOf(app).has(rel))) continue;
        report('FE_OWNER_REACHABLE', entryOf(unit), null, `${unit.root} is not mounted: no runtime import path leads from a route file under apps/${app}/src/app to it (a type-only import mounts nothing), so the page is never shown.`);
      }
    },
  },
];
