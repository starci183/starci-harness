// be-contracts-guard.mts - a fake that serves payload fixtures has a sandbox contract spec that names them.
import { allowsFile } from '../../../../slot/allows.mjs';
import { treeOf } from '../../../../architecture/required-files.mjs';
import { byCodeUnit } from '../../../../../lib/list.mjs';
import type { TreeRule } from '../../../rule.mjs';
import { atOf, type Skeleton } from '../../../skeleton.mjs';

const RULE = 'BE_CONTRACT_UNGUARDED';
const WORLD_SLOT = 'be.tests.world';
const CONTRACT_SLOT = 'be.tests.contract';
const FAKES = 'fakes/';
const PAYLOAD = /^([^/]+)\/payloads\/[^/]+\.json$/u;

/** By an import from its folder, by its path, or by its name handed to what reads a fixture. */
const namesFake = (skeleton: Skeleton, provider: string): boolean => [...skeleton.uses.map(use => use.specifier), ...skeleton.texts ?? []]
  .some(text => text === provider || `${text}/`.includes(`${FAKES}${provider}/`));

export const CONTRACT_GUARD_RULES: readonly TreeRule[] = [{
  codes: [RULE], sides: ['be'],
  judge({ tree, ask, report }) {
    const resolver = tree.config.hfs;
    const fixtures = new Map<string, string>();
    const specs = new Map<string, string[]>();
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
      const provider = PAYLOAD.exec(relative)?.[1];
      if (provider !== undefined && !fixtures.has(provider)) fixtures.set(provider, file);
    }
    for (const [provider, file] of [...fixtures].sort(([a], [b]) => a.localeCompare(b))) {
      const own = specs.get(provider) ?? [];
      if (own.some(spec => { const skeleton = tree.sources.get(spec)?.skeleton; return skeleton !== undefined && namesFake(skeleton, provider); })) continue;
      const why = own.length === 0
        ? `there is no src/tests/contract/${provider}/*.contract-spec.ts`
        : `none of the ${own.length} contract spec(s) under src/tests/contract/${provider}/ names fakes/${provider}/`;
      report(RULE, file, atOf(1, 1), `fakes/${provider}/ serves payload fixtures but no contract spec guards them: ${why}. A fixture that is not compared with the real provider drifts silently; add the sandbox contract spec (the contract helper of the world skips it when the sandbox config is absent).`);
    }
  },
}];
