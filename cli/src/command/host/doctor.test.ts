// The tools of this computer as `starci host doctor` judges them: Node 24 or newer, git and npm are required, gh is not. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import test from "node:test"
import { toolCalls } from "./doctor.js"

const ALL = { node: "24.21.0", git: "git version 2.51.0", npm: "11.6.0", gh: "gh version 2.80.0" }
const verdicts = (versions: Parameters<typeof toolCalls>[0]): Record<string, boolean | null> => Object.fromEntries(toolCalls(versions).map((call) => [call.id, call.ok]))

void test("a computer with every tool is green, and each call shows its version", () => {
    assert.deepEqual(verdicts(ALL), { "tool.node": true, "tool.git": true, "tool.npm": true, "tool.gh": true })
    assert.deepEqual(toolCalls(ALL).map((call) => call.evidence), Object.values(ALL))
})

void test("an old Node and a missing git or npm are red and say what is needed; a missing gh is only skipped", () => {
    assert.deepEqual(verdicts({ node: "22.9.0", git: undefined, npm: undefined, gh: undefined }), { "tool.node": false, "tool.git": false, "tool.npm": false, "tool.gh": null })
    assert.match(toolCalls({ ...ALL, node: "22.9.0" })[0]?.evidence ?? "", /needs 24 or newer, found 22\.9\.0/u)
})
