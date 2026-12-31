// The anchor check (shared/contexts/pages.ts): contexts/ holds the pages AGENTS.md names, each short, with live links and real commands.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { judgePages } from "../../shared/contexts/pages.js"
import type { KnownVerb } from "../../shared/contexts/pages.js"

const VERBS: readonly KnownVerb[] = [
    { path: ["lane", "gate"], flags: { push: { kind: "boolean" }, lane: { kind: "string", positional: true } } },
    { path: ["host", "up"], flags: { service: { kind: "string", positional: true } } },
    { path: ["host", "down"], flags: {} },
    { path: ["app", "secret"], flags: {}, forward: true },
]

const AGENTS = "# Harness\n\n| You change | Read |\n| --- | --- |\n| code | [code/be](contexts/code/be.md) |\n| a release | [work/release](contexts/work/release.md) |\n"

const judged = (files: Readonly<Record<string, string>>): string[] => {
    const root = mkdtempSync(join(tmpdir(), "pages-"))
    try {
        for (const [path, content] of Object.entries({ "AGENTS.md": AGENTS, "contexts/code/be.md": "# Back end\n", "contexts/work/release.md": "# Release\n", ...files })) {
            mkdirSync(dirname(join(root, path)), { recursive: true })
            writeFileSync(join(root, path), content)
        }
        return judgePages(root, VERBS).findings.map((found) => `${found.code} ${found.file}${found.line === undefined ? "" : `:${String(found.line)}`}`)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
}

void test("the pages of the table with live links and real commands are green", () => {
    const page = "# Back end\n\n## The end\n\n[release](../work/release.md), [here](#the-end), [web](https://example.test/x)\n\n`starci lane gate <name> --push` then:\n\n```\nstarci host up <id>   # or host nowhere\nstarci app secret set --env <dev unit>\nstarci host up|down <id>\n```\n\nThe `starci` program, `starci lane` commands, `starci <command> --help`.\n"
    assert.deepEqual(judged({ "contexts/code/be.md": page }), [])
})

void test("a file of contexts/ the table does not name and a page of the table that is not there are red", () => {
    assert.deepEqual(judged({ "contexts/code/fe.md": "# Front\n", "contexts/code/be.yaml": "a: 1\n" }), ["PAGE_UNKNOWN contexts/code/be.yaml", "PAGE_UNKNOWN contexts/code/fe.md"])
    assert.deepEqual(judged({ "AGENTS.md": `${AGENTS}| a test | [code/test](contexts/code/test.md) |\n` }), ["PAGE_MISSING contexts/code/test.md", "LINK_DEAD AGENTS.md:7"])
})

void test("a page over 700 words is red, the release page over 900", () => {
    const words = (count: number): string => `# T\n\n${"word ".repeat(count - 1)}\n| - |\n`
    assert.deepEqual(judged({ "contexts/code/be.md": words(700), "contexts/work/release.md": words(900) }), [])
    assert.deepEqual(judged({ "contexts/code/be.md": words(701), "contexts/work/release.md": words(901) }), ["PAGE_LONG contexts/code/be.md", "PAGE_LONG contexts/work/release.md"])
})

void test("a relative link to a file or a heading that is not there is red, in the pages and the documents round them", () => {
    assert.deepEqual(judged({ "contexts/code/be.md": "# Back end\n\n[a](lost.md)\n[b](../work/release.md#gone)\n`[c](not-a-link.md)`\n", "CONTRIBUTING.md": "# Change\n\n[d](#gone)\n", "skills/x/SKILL.md": "[e](gone.md)\n" }), ["LINK_DEAD contexts/code/be.md:3", "LINK_DEAD contexts/code/be.md:4", "LINK_DEAD CONTRIBUTING.md:3", "LINK_DEAD skills/x/SKILL.md:1"])
})

void test("a command with a verb or a flag the registry does not have is red, in a span and in a block", () => {
    const page = "# Back end\n\n`starci lane gates x` `starci lane gate x --force`\n\n```\nstarci host down now\n$ starci host restart\n```\n"
    assert.deepEqual(judged({ "contexts/code/be.md": page }), ["COMMAND_UNKNOWN contexts/code/be.md:3", "COMMAND_UNKNOWN contexts/code/be.md:3", "COMMAND_UNKNOWN contexts/code/be.md:6", "COMMAND_UNKNOWN contexts/code/be.md:7"])
})

void test("the models a Grammar page names are there with both pictures, and no other", () => {
    const agents = `${AGENTS}| a screen | [grammar/core](contexts/grammar/core.md) |\n`
    const table = "# Core\n\n| Your page | Model |\n| --- | --- |\n| a home | home |\n"
    const model = (name: string): Record<string, string> => Object.fromEntries(["1440.webp", "390.webp", "html"].map((part) => [`contexts/grammar/core/models/${name}.${part}`, "x"]))
    assert.deepEqual(judged({ "AGENTS.md": agents, "contexts/grammar/core.md": table, ...model("home") }), [])
    assert.deepEqual(judged({ "AGENTS.md": agents, "contexts/grammar/core.md": table, "contexts/grammar/core/models/list.html": "x" }), [
        "MODEL_UNNAMED contexts/grammar/core/models/list.html",
        "MODEL_PART contexts/grammar/core/models/list.1440.webp",
        "MODEL_PART contexts/grammar/core/models/list.390.webp",
        "MODEL_PART contexts/grammar/core/models/home.1440.webp",
        "MODEL_PART contexts/grammar/core/models/home.390.webp",
        "MODEL_PART contexts/grammar/core/models/home.html",
    ])
    const many = Array.from({ length: 16 }, (_, at) => `m${String(at)}`)
    const rows = many.map((name) => `| a page | ${name} |\n`).join("")
    assert.deepEqual(judged({ "AGENTS.md": agents, "contexts/grammar/core.md": `# Core\n\n| Your page | Model |\n| --- | --- |\n${rows}`, ...Object.assign({}, ...many.map(model)) as Record<string, string> }), ["MODEL_MANY contexts/grammar/core.md"])
})
