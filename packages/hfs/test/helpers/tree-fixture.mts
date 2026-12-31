// tree-fixture.mts - a small app on disk, judged by the rules of the tree a spec names.
import type { TestContext } from 'node:test';
import { loadArchitectureConfig } from '../../runtime/scripts/hfs/architecture/config.mjs';
import { runRules, type Finding, type TreeRule } from '../../runtime/scripts/hfs/tree/rule.mjs';
import { treeReader, type SideTree } from '../../runtime/scripts/hfs/tree/side-tree.mjs';
import { archFixture, ts, type ArchFixtureOptions } from './hfs-arch-fixture.mjs';

/** The aliases every side of an app declares. */
const ALIASES = { '@modules/*': ['./src/modules/*'], '@features/*': ['./src/features/*'], '@tests/*': ['./tests/*'] };
const tsconfigOf = (profile: 'be' | 'fe'): string => JSON.stringify({
  compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', jsx: 'preserve', allowJs: true, noEmit: true, experimentalDecorators: true, types: [], ...(profile === 'be' ? { paths: ALIASES } : {}) },
  include: ['src/**/*', 'apps/**/*'],
});

export const treeOfApp = (t: Pick<TestContext, 'after'>, options: ArchFixtureOptions): SideTree => {
  const root = archFixture(t, { ...options, files: { 'tsconfig.json': tsconfigOf(options.profile ?? 'be'), ...options.files } });
  return treeReader(ts).side(loadArchitectureConfig(root));
};

/** The findings of the rules over an app that holds these files, paths from the root of the side. */
export const judged = (t: Pick<TestContext, 'after'>, rules: readonly TreeRule[], options: ArchFixtureOptions): Finding[] => runRules(treeOfApp(t, options), rules);

/** `CODE path:line` of each finding, sorted. */
export const said = (findings: readonly Finding[]): string[] => findings.map(item => `${item.ruleId} ${item.path ?? ''}${item.line === undefined ? '' : `:${item.line}`}`).sort();
