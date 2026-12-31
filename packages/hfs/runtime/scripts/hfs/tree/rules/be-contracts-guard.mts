// be-contracts-guard.mts - a fake that serves payload fixtures has a sandbox contract spec beside it that imports the fake.
import { allowsFile } from '../../allows.mjs';
import { treeOf } from '../../architecture/required-files.mjs';
import { byCodeUnit } from '../../../lib/list.mjs';
import type { TreeRule } from '../rule.mjs';
import { atOf, type Skeleton } from '../skeleton.mjs';

const RULE = 'BE_CONTRACT_UNGUARDED';
const WORLD_SLOT = 'be.tests.world';
const CONTRACT_SLOT = 'be.tests.contract';
const FAKES = 'fakes/';
const PAYLOAD = /^([^/]+)\/payloads\/[^/]+\.json$/u;

/** A spec imports a fake by its folder, or through a module the fakes share at their root. */
const importsFake = (skeleton: Skeleton, provider: string, providers: ReadonlySet<string>): boolean => skeleton.uses.some(({ specifier }) => {
  const parts = specifier.split('/');
  const fakes = parts.lastIndexOf('fakes');
  if (fakes < 0 || fakes === parts.length - 1) return false;
  const next = parts[fakes + 1] ?? '';
  return next === provider || (fakes === parts.length - 2 && !providers.has(next));
});

export const CONTRACT_GUARD_RULES: readonly TreeRule[] = [{
  codes: [RULE], sides: ['be'],
  judge({ tree, ask, report }) {
    const resolver = tree.config.hfs;
    const fixtures = new Map<string, string>();
    const specs = new Map<string, string[]>();
    const providers = new Set<string>();
    for (const file of [...treeOf(tree.config.root).files].sort(byCodeUnit)) {
      const classified = ask.classify(file);
      if (classified.status !== 'owned') continue;
      if (classified.slot === CONTRACT_SLOT) {
        const provider = classified.bindings?.['provider'];
        if (provider !== undefined && file.endsWith('.contract-spec.ts')) specs.set(provider, [...specs.get(provider) ?? [], file]);
        continue;
      }
      const verdict = classified.slot === WORLD_SLOT ? allowsFile(resolver, file) : null;
      if (!verdict?.relative.startsWith(FAKES)) continue;
      const relative = verdict.relative.slice(FAKES.length);
      if (relative.includes('/')) providers.add(relative.slice(0, relative.indexOf('/')));
      const provider = PAYLOAD.exec(relative)?.[1];
      if (provider !== undefined && !fixtures.has(provider)) fixtures.set(provider, file);
    }
    const { helper } = ask.params?.contractShape ?? { helper: '' };
    for (const [provider, file] of [...fixtures].sort(([a], [b]) => a.localeCompare(b))) {
      const own = specs.get(provider) ?? [];
      if (own.some(spec => { const skeleton = tree.sources.get(spec)?.skeleton; return skeleton !== undefined && importsFake(skeleton, provider, providers); })) continue;
      const why = own.length === 0
        ? `there is no src/tests/contract/${provider}/*.contract-spec.ts`
        : `none of the ${own.length} contract spec(s) under src/tests/contract/${provider}/ both references the ${provider} fixtures and asserts expect(${helper}(real)).toEqual(${helper}(fixture))`;
      report(RULE, file, atOf(1, 1), `fakes/${provider}/ serves payload fixtures but no contract spec guards them: ${why}. A fixture that is not compared with the real provider drifts silently; add the sandbox contract spec (the contract helper of the world skips it when the sandbox config is absent).`);
    }
  },
}];
