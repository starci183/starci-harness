// proves: BE_SPEC_INDEX_MISSING
// proves: BE_UNIT_SPEC_NOT_STAGED
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { appDeclaration, sideFixture, ts } from '../../../../test/helpers/side-fixture.mjs';
import type { FileMap, Side } from '../../../../test/helpers/side-fixture.mjs';
import { checkSelectedStructure } from "../check/check-structure.mjs"
import { appRepo, FILES, runPass, write } from "../../../../test/helpers/structure-fixture.mjs"
import { scenarioFindings } from '../rules/test/scenario-index.mjs';
import { stagedSpecFindings } from '../rules/test/staged-specs.mjs';
import { loadSlotManifest } from '../slot/slots.mjs';

function fixture(t: TestContext, profile: Side, files: FileMap) {
  return sideFixture(t, { profile, files: {
    ...files,
    '../hfs.json': JSON.stringify({ ...appDeclaration(profile, { apps: [{ name: profile === 'be' ? 'core' : 'web', kind: profile === 'be' ? 'api' : 'next' }] }) }),
  } });
}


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
    const judge = (paths = files) => scenarioFindings(root, paths)
    assert.deepEqual(judge(), [])
    assert.equal(judge([dir + spec])[0]?.code, "BE_SPEC_INDEX_MISSING")
    assert.equal(judge([index])[0]?.path, index)
    for (const broken of ["[", "version: 1\nversion: 2", { ...data, version: 2 }, { ...data, purpose: " " }, { ...data, fake: true },
        { ...data, specs: { ["../" + spec]: scenario } }, { ...data, specs: { [spec]: scenario, ["another." + kind + "-spec.ts"]: scenario } },
        ...[{ scenarios: [] }, { rerunWhen: "once" }, { addWhen: [""] }, { scenarios: [{ when: "start" }] }].map(change => ({ ...data, specs: { [spec]: { ...scenario, ...change } } }))]) {
        write(root, index, typeof broken === "string" ? broken : JSON.stringify(broken))
        assert.equal(judge()[0]?.code, "BE_SPEC_INDEX_MISSING", JSON.stringify(broken))
    }
})

test("a focused check reads just the selected scenario folder and catches stale and missing entries", t => {
    const dir = "be/src/tests/integration/orders/"
    const spec = "pay.integration-spec.ts"
    const index = dir + "index.yaml"
    const files = { ...FILES, [dir + spec]: "export {}", [index]: "bad", "be/src/tests/e2e/another/index.yaml": "bad" }
    const root = appRepo(t, files)
    const judge = (name: string, tracked = Object.keys(files)) => checkSelectedStructure(root, "hfs", [name], tracked, () => undefined).findings
        .filter(finding => finding.code === "BE_SPEC_INDEX_MISSING" || finding.code === "HFS_SLOT_UNDECLARED")
    assert.deepEqual(judge(dir + spec).map(row => row.path), [index])
    write(root, index, JSON.stringify({ version: 1, purpose: "payment", specs: { [spec]: scenario } }))
    assert.deepEqual(judge(index), [])
    assert.deepEqual(judge(dir + spec), [])
    assert.equal(judge(index, Object.keys(files).filter(file => file !== dir + spec))[0]?.code, "BE_SPEC_INDEX_MISSING")
})


test("a later structure pass follows index edits when no test has changed", async t => {
    const dir = "be/src/tests/e2e/orders/"
    const spec = "pay.e2e-spec.ts"
    const index = dir + "index.yaml"
    const valid = JSON.stringify({ version: 1, purpose: "payment", specs: { [spec]: scenario } })
    const root = appRepo(t, { ...FILES, [dir + spec]: "export {}", [index]: valid })
    const check = async () => (await runPass(root)).result.findings.filter(item => item.code === "BE_SPEC_INDEX_MISSING").map(item => item.path)
    assert.deepEqual(await check(), [])
    assert.deepEqual(await check(), [])
    write(root, index, "version: 2")
    assert.deepEqual(await check(), [index])
    write(root, index, valid)
    assert.deepEqual(await check(), [])
})
