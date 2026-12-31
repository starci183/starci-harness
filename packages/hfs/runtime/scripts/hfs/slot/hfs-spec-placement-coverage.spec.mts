// proves: BE_SPEC_PLACEMENT
// proves: BE_SPEC_PLACEMENT
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSlotResolver, loadSlotManifest, resolveRepoDeclaration } from './slots.mjs';
import { specPlacementFindings } from '../rules/test/spec-placement.mjs';

const manifest = loadSlotManifest();
const resolverFor = () => createSlotResolver(manifest, resolveRepoDeclaration(manifest, {
  hfs: manifest.major,
  kind: 'app',
  project: 'placement-proof',
  sides: {
    be: { kinds: ['api'], apps: [{ name: 'core', kind: 'api' }] },
    fe: { apps: [{ name: 'web', kind: 'next' }] },
  },
}, { side: 'be' }));

test(`invalid back-end spec locations are refused`, () => {
  const files = [
    'apps/core/src/core.composition.spec.ts',
    'scripts/x.spec.mjs',
    'tools/seed.test.cjs',
    'src/features/api/orders/application/place-order.spec.ts',
    'src/tests/misc/other.e2e-spec.ts',
  ];
  const findings = specPlacementFindings({ files, resolver: resolverFor() });
  assert.deepEqual(findings.map((finding) => [finding.code, finding.path]), [
    ['BE_SPEC_PLACEMENT', 'apps/core/src/core.composition.spec.ts'],
    ['BE_SPEC_PLACEMENT', 'scripts/x.spec.mjs'],
    ['BE_SPEC_PLACEMENT', 'tools/seed.test.cjs'],
    ['BE_SPEC_PLACEMENT', 'src/features/api/orders/application/place-order.spec.ts'],
    ['BE_SPEC_PLACEMENT', 'src/tests/misc/other.e2e-spec.ts'],
  ]);
});

test(`valid service, integration and contract test layers pass`, () => {
  const files = [
    'src/modules/domain/billing/invoice.service.ts',
    'src/modules/domain/billing/invoice.service.spec.ts',
    'src/tests/integration/orders/claim.integration-spec.ts',
    'src/tests/contract/provider/message.contract-spec.ts',
    'scripts/rotate-logs.mjs',
    'node_modules/library/x.spec.ts',
  ];
  assert.deepEqual(specPlacementFindings({ files, resolver: resolverFor() }), []);
});

test(`a nivoos package keeps its specs beside its flows, as its slot asks`, () => {
  const resolver = createSlotResolver(manifest, resolveRepoDeclaration(manifest, {
    hfs: manifest.major,
    kind: 'app',
    project: 'placement-proof',
    sides: { be: { kinds: ['api'], apps: [{ name: 'core', kind: 'api' }] }, nivoos: { packages: [{ name: 'shop' }] } },
  }));
  const files = ['packages/shop/src/agents/sales/one-way.flow.spec.ts', 'scripts/x.spec.mjs'];
  assert.deepEqual(specPlacementFindings({ files, resolver }).map((finding) => finding.path), ['scripts/x.spec.mjs']);
});

test('a banned kind of test file and a testing/ folder are placement findings', () => {
  const files = ['src/modules/domain/cart/cart.test.ts', 'src/modules/domain/cart/schema.int-spec.ts', 'src/tests/e2e/cart/flow.harness-spec.ts', 'src/modules/domain/cart/testing/mock.ts'];
  assert.deepEqual(specPlacementFindings({ files, resolver: resolverFor() }).map((finding) => finding.path), files);
});
