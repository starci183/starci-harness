// Nothing of the harness stands unread (contexts/harness/cli/structure-change.yaml): every command is named by a flow or a hook, which says when to use it, a command
// contexts/update names exists, and AGENTS.md sends an agent to the map. That the map leads to every truth is `contexts anatomy`'s. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { parse } from "yaml"
import { ALL_VERBS } from "../../registry.js"
import { spellingOf } from "../../shared/verb.js"

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url))
const UPDATE = join(ROOT, "contexts", "update")

const filesUnder = (dir: string, pattern: RegExp): string[] =>
    readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && pattern.test(entry.name))
        .map((entry) => join(entry.parentPath, entry.name))

/** Where a reader decides to use a command: the flows and the hooks. */
const readers = [...filesUnder(join(ROOT, "flows"), /\.yaml$/), ...filesUnder(join(ROOT, "hooks"), /\.yaml$/)]
    .map((file) => readFileSync(file, "utf8"))
    .join("\n")

/** The commands that only read and leave with their exception (contexts/harness/cli/reading.yaml): no new line is written for them. */
const leaving = (parse(readFileSync(join(ROOT, "contexts", "harness", "cli", "structure-exceptions.yaml"), "utf8")) as { data: { exceptions: { rule: string; commands: string[] }[] } }).data.exceptions
    .filter((entry) => entry.rule === "contexts/harness/cli/reading.yaml")
    .flatMap((entry) => entry.commands)

/** Whether `text` names the command: `starci <spelling>`, or the spelling at the start of a code span. */
const names = (text: string, spelling: string): boolean => new RegExp(`(?:starci |\`)${spelling}(?![\\w-])`).test(text)

void test("every command is named by a flow or a hook", () => {
    const unread = ALL_VERBS.map(spellingOf).filter((spelling) => !leaving.includes(spelling) && !names(readers, spelling))
    assert.deepEqual(unread, [], "no flow or hook says when to use these commands: write the step or the `cli` of the need where a reader decides (contexts/update/harness/add-command-or-flag.yaml)")
})

void test("AGENTS.md sends an agent to the map first", () => {
    const [first] = readFileSync(join(ROOT, "AGENTS.md"), "utf8").matchAll(/\]\(([^)]+)\)/g)
    assert.equal(first?.[1], "contexts/index/main.md", "the first link of AGENTS.md is the map of what to read")
})

void test("a command a page of contexts/update names exists", () => {
    const groups = new Set(ALL_VERBS.map((verb) => verb.path[0]))
    const spellings = ALL_VERBS.map(spellingOf)
    const missing = filesUnder(UPDATE, /\.(?:md|yaml)$/).flatMap((page) =>
        [...readFileSync(page, "utf8").matchAll(/`starci ([a-z][a-z-]*)((?: [a-z][a-z-]*)?)((?: [a-z][a-z-]*)?)/g)]
            .filter(([, group = "", action = "", third = ""]) => !(groups.has(group) && (spellings.includes(`${group}${action}`) || spellings.includes(`${group}${action}${third}`) || spellings.includes(group) || action === "")))
            .map(([, group = "", action = ""]) => `${relative(ROOT, page).replaceAll("\\", "/")}: starci ${group}${action}`))
    assert.deepEqual(missing, [], "word the page with the command as it is today")
})

void test("a command no reader names is found", () => {
    assert.ok(names("run `starci npm ci` first", "npm ci"))
    assert.ok(!names("run `starci npm ci-extra`", "npm ci"))
})
