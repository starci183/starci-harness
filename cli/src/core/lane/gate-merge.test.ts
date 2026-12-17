// A merge git stops on uncommitted files is a dirty-tree refusal with the files, not a generic merge abort; a real conflict still names its files.
import assert from "node:assert/strict"
import test from "node:test"
import { mergeFailure } from "./gate.js"

const OVERWRITE = "error: Your local changes to the following files would be overwritten by merge:\n\t.cache/check/test/packages-a.jsonl\n\t.cache/check/types/packages-a.jsonl\nPlease commit your changes or stash them before you merge.\nAborting"

void test("local changes the merge would overwrite are LANE_GATE_DIRTY and name the files", () => {
    const refusal = mergeFailure("origin/dev", [], OVERWRITE)
    assert.equal(refusal.code, "LANE_GATE_DIRTY")
    assert.match(refusal.message, /\.cache\/check\/test\/packages-a\.jsonl, \.cache\/check\/types\/packages-a\.jsonl/u)
})

void test("untracked files in the way are LANE_GATE_DIRTY too", () => {
    assert.equal(mergeFailure("origin/dev", [], "error: The following untracked working tree files would be overwritten by merge:\n\tx.txt\nAborting").code, "LANE_GATE_DIRTY")
})

void test("a conflict names its files, and any other failure keeps git's message", () => {
    const conflict = mergeFailure("origin/dev", ["a.ts"], "CONFLICT")
    assert.equal(conflict.code, "LANE_GATE_CONFLICT")
    assert.match(conflict.message, /conflicts in a\.ts/u)
    const other = mergeFailure("origin/dev", [], "fatal: refusing to merge unrelated histories")
    assert.equal(other.code, "LANE_GATE_CONFLICT")
    assert.match(other.message, /unrelated histories/u)
})
