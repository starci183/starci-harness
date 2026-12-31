import assert from "node:assert/strict"
import test from "node:test"
import { archFixture, runArch } from "../../../../test/helpers/hfs-arch-fixture.mjs"

test("a file directly in a kind folder is no feature: neither a required folder nor a feature shape is asked of it", (t) => {
    const report = runArch(archFixture(t, {
        files: {
            "src/features/api/parcel-homes.spec.ts": "export {}\n",
            "src/features/api/parcels/notes.ts": "export {}\n",
        },
    }))
    const of = (path: string): string[] => report.violations.filter((item: { ruleId: string; path: string }) => ["HFS_REQUIRED_FILE_MISSING", "BE_FEATURE_SHAPE"].includes(item.ruleId) && item.path.startsWith(path)).map((item: { ruleId: string }) => item.ruleId)
    assert.deepEqual(of("src/features/api/parcel-homes.spec.ts"), [])
    assert.ok(of("src/features/api/parcels/").includes("HFS_REQUIRED_FILE_MISSING"), "a feature folder still owes its files")
    assert.ok(of("src/features/api/parcels/notes.ts").includes("BE_FEATURE_SHAPE"), "and its shape")
})
