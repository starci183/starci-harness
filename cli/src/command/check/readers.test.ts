// An agent comes to what it has to read (contexts/harness/cli/structure-change.yaml): AGENTS.md sends it to the map. That the map leads to every truth, flow and
// hook, and that a flow or a hook calls every command that changes something, is `contexts anatomy`'s. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url))

void test("AGENTS.md sends an agent to the map first", () => {
    const [first] = readFileSync(join(ROOT, "AGENTS.md"), "utf8").matchAll(/\]\(([^)]+)\)/g)
    assert.equal(first?.[1], "contexts/index/main.md", "the first link of AGENTS.md is the map of what to read")
})
