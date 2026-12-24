// Nothing of the harness stands unread (contexts/harness/cli.md HARNESS-CLI-9): every command is named by a context or a skill, which says when to use it, every page of
// contexts/update is reached from its table, and a command such a page names exists. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { parse } from "yaml"
import { ALL_VERBS } from "../../registry.js"
import { scopeOf } from "../../core/contexts/search-corpus.js"
import { spellingOf } from "../../shared/verb.js"

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url))
const UPDATE = join(ROOT, "contexts", "update")
const ENTRY = join(UPDATE, "README.md")

const filesUnder = (dir: string, pattern: RegExp): string[] =>
    readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && pattern.test(entry.name))
        .map((entry) => join(entry.parentPath, entry.name))

/** Where a reader decides to use a command: the contexts and the skills, without the generated indexes. */
const readers = [...filesUnder(join(ROOT, "contexts"), /\.(md|ya?ml)$/), ...filesUnder(join(ROOT, "skills"), /\.md$/)]
    .filter((file) => !/(?:index|-sections)\.md$/.test(file))
    .map((file) => readFileSync(file, "utf8"))
    .join("\n")

/** The commands that only read and leave with their exception (HARNESS-CLI-6): no new line is written for them. */
const leaving = (parse(readFileSync(join(ROOT, "policy", "cli.yaml"), "utf8")) as { exceptions: { rule: string; commands: string[] }[] }).exceptions
    .filter((entry) => entry.rule === "HARNESS-CLI-6")
    .flatMap((entry) => entry.commands)

/** Whether `text` names the command: `starci <spelling>`, or the spelling at the start of a code span. */
const names = (text: string, spelling: string): boolean => new RegExp(`(?:starci |\`)${spelling}(?![\\w-])`).test(text)

/** The pages of `dir` no chain of links from `entry` reaches. */
const unreached = (entry: string, dir: string): string[] => {
    const seen = new Set<string>([entry])
    for (const page of seen) {
        for (const [, link = ""] of readFileSync(page, "utf8").matchAll(/\]\(([^)#]+\.md)(?:#[^)]*)?\)/g)) {
            const target = resolve(dirname(page), link)
            if (target.startsWith(dir) && existsSync(target)) seen.add(target)
        }
    }
    return filesUnder(dir, /\.md$/).filter((page) => !seen.has(page)).map((page) => relative(dir, page).replaceAll("\\", "/"))
}

void test("every command is named by a context or a skill", () => {
    const unread = ALL_VERBS.map(spellingOf).filter((spelling) => !leaving.includes(spelling) && !names(readers, spelling))
    assert.deepEqual(unread, [], "no context or skill says when to use these commands: write the line where a reader decides (contexts/update/harness/add-command-or-flag.md)")
})

void test("every page of contexts/update is reached from its table", () => {
    assert.deepEqual(unreached(ENTRY, UPDATE), [], "add each page to the table of contexts/update/README.md or of a page it links")
    assert.ok(readFileSync(join(ROOT, "AGENTS.md"), "utf8").includes("contexts/update/README.md"), "AGENTS.md sends an agent to contexts/update/README.md")
})

void test("a command a page of contexts/update names exists", () => {
    const groups = new Set(ALL_VERBS.map((verb) => verb.path[0]))
    const spellings = ALL_VERBS.map(spellingOf)
    const missing = filesUnder(UPDATE, /\.md$/).flatMap((page) =>
        [...readFileSync(page, "utf8").matchAll(/`starci ([a-z][a-z-]*)((?: [a-z][a-z-]*)?)/g)]
            .filter(([, group = "", action = ""]) => !(groups.has(group) && (spellings.includes(`${group}${action}`) || spellings.includes(group) || action === "")))
            .map(([, group = "", action = ""]) => `${relative(ROOT, page).replaceAll("\\", "/")}: starci ${group}${action}`))
    assert.deepEqual(missing, [], "word the page with the command as it is today")
})

void test("a command no reader names and a page no table links are found", () => {
    assert.ok(names("run `starci npm ci` first", "npm ci"))
    assert.ok(!names("run `starci npm ci-extra`", "npm ci"))
    const dir = mkdtempSync(join(tmpdir(), "readers-"))
    try {
        writeFileSync(join(dir, "README.md"), "[one](one.md#do)")
        writeFileSync(join(dir, "one.md"), "back to [the table](README.md)")
        writeFileSync(join(dir, "lost.md"), "")
        assert.deepEqual(unreached(join(dir, "README.md"), dir), ["lost.md"])
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
})

void test("a search of the Grammar's scope finds its update pages", () => {
    assert.equal(scopeOf("contexts/update/grammar/add-prop.md"), "grammars")
    assert.equal(scopeOf("contexts/update/app/take-grammar-version.md"), "grammars")
    assert.equal(scopeOf("contexts/update/app/take-version.md"), "harness")
})
