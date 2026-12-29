// proves: BE_TEST_TOPOLOGY
// proves: BE_UNIT_SPEC_NOT_STAGED
// proves: BE_CONTRACT_UNGUARDED
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { appDeclaration, archFixture, ts } from './helpers/hfs-arch-fixture.mjs';
import type { FileMap, Side } from './helpers/hfs-arch-fixture.mjs';
import { checkHfs } from '../runtime/scripts/hfs/architecture/hfs.mjs';
import { checkSelectedStructure } from "../runtime/scripts/hfs/check-structure.mjs"
import { appRepo, FILES, runPass, write } from "./check-cache-structure-support.mjs"
import { testTopologyFindings } from '../runtime/scripts/hfs/rules/test-topology.mjs';
import { checkContractFixtureGuard } from '../runtime/scripts/hfs/architecture/contract-fixture-guard.mjs';
import { loadArchitectureConfig } from '../runtime/scripts/hfs/architecture/config.mjs';
import { buildTypeScriptContext } from '../runtime/scripts/hfs/architecture/typescript.mjs';
import { buildHfsGraph } from '../runtime/scripts/hfs/architecture/hfs-graph.mjs';
import { byCodeUnit } from '../runtime/scripts/lib/list.mjs';
import { stagedSpecFindings } from '../runtime/scripts/hfs/rules/staged-specs.mjs';
import { loadSlotManifest } from '../runtime/scripts/hfs/slots.mjs';

function fixture(t: TestContext, profile: Side, files: FileMap) {
  return archFixture(t, { profile, files: {
    ...files,
    '../hfs.json': JSON.stringify({ ...appDeclaration(profile, { apps: [{ name: profile === 'be' ? 'core' : 'web', kind: profile === 'be' ? 'api' : 'next' }] }) }),
  } });
}

function contractFindings(root: string) {
  const config = loadArchitectureConfig(root);
  const context = buildTypeScriptContext(config, ts, []);
  const graph = buildHfsGraph(config, context);
  return checkContractFixtureGuard({ config, context, graph }).violations;
}

const payload = 'src/tests/world/fakes/gateway/payloads/payment.json';
const contract = 'src/tests/contract/gateway/payment.contract-spec.ts';
const guard = `import { shapeOf } from '../../world/payload-shape.policy';
import { renderPayload } from '../../world/fakes/payload.service';
declare const real: unknown;
it('matches the provider fixture', () => {
  expect(shapeOf(real)).toEqual(shapeOf(renderPayload('gateway', 'payment')));
});
`;

test(`backend rejects unsupported test suffixes`, t => {
  const root = fixture(t, 'be', {
    'src/modules/domain/cart/schema.int-spec.ts': 'export {};',
    'src/tests/e2e/cart/flow.harness-spec.ts': 'export {};',
  });
  const hits = checkHfs({ root, kinds: ['backend'] }).violations.filter(hit => hit.ruleId === 'BE_TEST_TOPOLOGY');
  assert.deepEqual(hits.map(hit => hit.ruleId), ['BE_TEST_TOPOLOGY', 'BE_TEST_TOPOLOGY']);
  assert.deepEqual(hits.map(hit => hit.path).sort(byCodeUnit), ['src/modules/domain/cart/schema.int-spec.ts', 'src/tests/e2e/cart/flow.harness-spec.ts']);
});

test(`backend accepts sanctioned test names`, t => {
  const root = fixture(t, 'be', {
    'src/modules/domain/cart/cart.service.spec.ts': 'export {};',
    'src/tests/integration/cart/cart.integration-spec.ts': 'export {};',
    'src/tests/e2e/cart/cart.e2e-spec.ts': 'export {};',
    'src/tests/contract/gateway/payment.contract-spec.ts': 'export {};',
  });
  assert.deepEqual(checkHfs({ root, kinds: ['backend'] }).violations.filter(hit => hit.ruleId === 'BE_TEST_TOPOLOGY'), []);
});

test(`frontend passes unsupported backend suffixes without topology judgment`, t => {
  const root = fixture(t, 'fe', {
    'apps/web/src/app/schema.int-spec.ts': 'export {};',
    'apps/web/src/app/flow.harness-spec.ts': 'export {};',
  });
  assert.deepEqual(checkHfs({ root, kinds: ['frontend'] }).violations.filter(hit => hit.ruleId === 'BE_TEST_TOPOLOGY'), []);
});

test(`topology tree rejects test aliases and extra jest configuration`, t => {
  const files = ['src/modules/domain/cart/cart.test.ts', 'src/modules/domain/cart/testing/mock.ts', 'jest.config.e2e.js', 'package.json'];
  const root = fixture(t, 'be', { 'package.json': JSON.stringify({ jest: {} }) });
  assert.deepEqual(testTopologyFindings({ repoRoot: root, files }).map(hit => hit.code), Array(4).fill('BE_TEST_TOPOLOGY'));
});

test(`topology tree accepts colocated specs and one root jest configuration`, t => {
  const root = fixture(t, 'be', {});
  assert.deepEqual(testTopologyFindings({ repoRoot: root, files: ['src/modules/domain/cart/cart.service.spec.ts', 'jest.config.js'] }), []);
});

test(`contract guard rejects an unguarded provider payload`, t => {
  const root = fixture(t, 'be', { [payload]: '{}' });
  assert.deepEqual(contractFindings(root).map(hit => hit.ruleId), ['BE_CONTRACT_UNGUARDED']);
  assert.deepEqual(contractFindings(root).map(hit => hit.path), [payload]);
});

test(`contract guard accepts a fixture compared with the real provider shape`, t => {
  const root = fixture(t, 'be', { [payload]: '{}', [contract]: guard });
  assert.deepEqual(contractFindings(root), []);
});

const policy = 'be/src/modules/domain/order/order.policy.ts';
const policyText = 'export const allowed = (amount) => amount > 0;';

{
  test(`staged specs reject a new measured logic file staged without its sibling spec`, () => {
    const found = stagedSpecFindings(loadSlotManifest(), [policy], new Set([policy]), { ts, staged: () => policyText });
    assert.deepEqual(found.map((hit: { code: string }) => hit.code), ['BE_UNIT_SPEC_NOT_STAGED']);
    assert.deepEqual(found.map((hit: { file: string }) => hit.file), [policy]);
  });

  test(`staged specs pass a logic file staged with its spec and a constants-only file`, () => {
    const manifest = loadSlotManifest();
    const spec = 'be/src/modules/domain/order/order.policy.spec.ts';
    assert.deepEqual(stagedSpecFindings(manifest, [policy, spec], new Set([policy, spec]), { ts, staged: () => policyText }), []);
    assert.deepEqual(stagedSpecFindings(manifest, [policy], new Set([policy]), { ts, staged: () => 'export const STATUS = 1;' }), []);
  });
}


const scenario = { rerunWhen: ["a receipt changes"], scenarios: [{ when: "a payment is repeated", expect: "one receipt" }], addWhen: ["another payment state"] }
for (const kind of ["e2e", "integration", "contract"]) test("a " + kind + " group indexes exactly the specs it owns", t => {
    const dir = "src/tests/" + kind + "/orders/"
    const spec = "pay." + kind + "-spec.ts"
    const index = dir + "index.yaml"
    const files = [dir + spec, index]
    const data = { version: 1, purpose: "payment", specs: { [spec]: scenario } }
    const root = fixture(t, "be", { [files[0]!]: "export {}", [index]: JSON.stringify(data) })
    const judge = (paths = files) => testTopologyFindings({ repoRoot: root, files: paths })
    assert.deepEqual(judge(), [])
    assert.equal(judge([dir + spec])[0]?.code, "BE_TEST_TOPOLOGY")
    assert.equal(judge([index])[0]?.path, index)
    for (const broken of ["[", "version: 1\nversion: 2", { ...data, version: 2 }, { ...data, purpose: " " }, { ...data, fake: true },
        { ...data, specs: { ["../" + spec]: scenario } }, { ...data, specs: { [spec]: scenario, ["another." + kind + "-spec.ts"]: scenario } },
        ...[{ scenarios: [] }, { rerunWhen: "once" }, { addWhen: [""] }, { scenarios: [{ when: "start" }] }].map(change => ({ ...data, specs: { [spec]: { ...scenario, ...change } } }))]) {
        write(root, index, typeof broken === "string" ? broken : JSON.stringify(broken))
        assert.equal(judge()[0]?.code, "BE_TEST_TOPOLOGY", JSON.stringify(broken))
    }
})

test("a focused check reads just the selected scenario folder and catches stale and missing entries", t => {
    const dir = "be/src/tests/integration/orders/"
    const spec = "pay.integration-spec.ts"
    const index = dir + "index.yaml"
    const files = { ...FILES, [dir + spec]: "export {}", [index]: "bad", "be/src/tests/e2e/another/index.yaml": "bad" }
    const root = appRepo(t, files)
    const judge = (name: string, tracked = Object.keys(files)) => checkSelectedStructure(root, "hfs", [name], tracked, () => undefined).findings
        .filter(finding => finding.code === "BE_TEST_TOPOLOGY" || finding.code === "HFS_SLOT_UNDECLARED")
    assert.deepEqual(judge(dir + spec).map(row => row.path), [index])
    write(root, index, JSON.stringify({ version: 1, purpose: "payment", specs: { [spec]: scenario } }))
    assert.deepEqual(judge(index), [])
    assert.deepEqual(judge(dir + spec), [])
    assert.equal(judge(index, Object.keys(files).filter(file => file !== dir + spec))[0]?.code, "BE_TEST_TOPOLOGY")
})


test("a cached structure pass follows index edits when no test has changed", async t => {
    const dir = "be/src/tests/e2e/orders/"
    const spec = "pay.e2e-spec.ts"
    const index = dir + "index.yaml"
    const valid = JSON.stringify({ version: 1, purpose: "payment", specs: { [spec]: scenario } })
    const root = appRepo(t, { ...FILES, [dir + spec]: "export {}", [index]: valid })
    const check = async () => (await runPass(root)).pass.result.findings.filter(item => item.code === "BE_TEST_TOPOLOGY").map(item => item.path)
    assert.deepEqual(await check(), [])
    assert.deepEqual(await check(), [])
    write(root, index, "version: 2")
    assert.deepEqual(await check(), [index])
    write(root, index, valid)
    assert.deepEqual(await check(), [])
})
