// The edit hook names the truths that hold for a file (shared/truth-paths.ts): which ones, the closest first, and how many are shown. The first specs judge
// the lookup on truths of their own; the last one is the list of real paths of this repository, each with the truths an editor has to be told of.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { runtimeRoot } from "./state/ledger.js"
import { holdingsFor, sayTruths, truthsOfEdit } from "./truth-paths.js"
import type { Constraint, Truth } from "./truth-tree.js"

const truth = (name: string, doc: Readonly<Record<string, unknown>>, kind: Truth["kind"] = "rule", family?: string): Truth =>
    ({ domain: "grammar", kind, family, name, short: name.split("/").at(-1) ?? "", file: `${name}.yaml`, lines: 1, doc: { ask: `What of ${name}?`, ...doc } })
const job = (name: string, paths: readonly string[]): Constraint => ({ job: name, file: `constraints/${name}.yaml`, when: `you do ${name}`, paths: [...paths], needs: [{ know: "why", where: "app", missing: "stop" }], lines: 4 })
const namesFor = (truths: readonly Truth[], path: string, text = "", constraints: readonly Constraint[] = []): string[] => holdingsFor({ constraints, truths }, path, text).map((one) => one.name)

void test("a truth holds for the files its paths name, and for no other", () => {
    const truths = [truth("tone", { paths: ["packages/grammar/src/**/*.css"] }), truth("silent", {})]
    assert.deepEqual(namesFor(truths, "packages/grammar/src/core/look-fields.css"), ["tone"])
    assert.deepEqual(namesFor(truths, "packages/grammar/src/core/dna.ts"), [])
    assert.deepEqual(namesFor(truths, "README.md"), [])
})

void test("a truth with `edits` holds only when the text speaks of it", () => {
    const pin = truth("take-version", { paths: ["<app>/**/package.json"], edits: ["starci-harness", "@starci/"] })
    assert.deepEqual(namesFor([pin], "<app>/package.json", '"starci-harness": "1.0.27"'), ["take-version"])
    assert.deepEqual(namesFor([pin], "<app>/fe/apps/web/package.json", '"@starci/grammar": "0.64.1"'), ["take-version"])
    assert.deepEqual(namesFor([pin], "<app>/package.json", '"zod": "4.0.0"'), [])
    assert.deepEqual(namesFor([pin], "packages/hfs/package.json", '"@starci/tsconfig": "1.0.0"'), [], "a file of the harness is no file of an app")
})

void test("the place of a component says its role, its look and its vendor, never the component whose name begins the same", () => {
    const truths = [
        truth("role/card", { data: { renderers: ["SurfaceCard"] } }, "role"),
        truth("role/list", { data: { renderers: ["SurfaceCardList"] } }, "role"),
        truth("core/look/surface-card.edge", {}, "look", "core"),
        truth("offset-pop/look/surface-card.edge", {}, "look", "offset-pop"),
        truth("vendor/card", { data: { wrappers: [{ file: "core/composite/SurfaceCard/index.tsx", wraps: ["Card"] }] } }, "vendor"),
    ]
    assert.deepEqual(namesFor(truths, "packages/grammar/src/core/composite/SurfaceCard/index.tsx").sort((left, right) => left.localeCompare(right)), ["role/card", "vendor/card"])
    assert.deepEqual(namesFor(truths, "packages/grammar/src/core/look-surfaces.css", ".starci-core-surface-card__body { gap: 0 }").sort((left, right) => left.localeCompare(right)), ["core/look/surface-card.edge", "role/card"])
    assert.deepEqual(namesFor(truths, "packages/grammar/src/core/look-surfaces.css", ".starci-core-surface-card-list { gap: 0 }"), ["role/list"])
})

void test("the closest path comes first, then the truth that shares most words with the text", () => {
    const truths = [
        truth("wide", { paths: ["cli/**"] }),
        truth("shadow", { paths: ["cli/src/**"], answer: "A shadow has one direction." }),
        truth("border", { paths: ["cli/src/**"], answer: "A border has one width." }),
    ]
    assert.deepEqual(namesFor(truths, "cli/src/a.ts", "the border width"), ["border", "shadow", "wide"])
})

void test("the constraints of a job hold for the files its paths name", () => {
    assert.deepEqual(namesFor([], "<app>/fe/apps/web/page.tsx", "", [job("screen", ["<app>/fe/apps/**/*.tsx"]), job("server", ["infra/vps/**"])]), ["constraints/screen"])
})

void test("at most ten lines are said: the constraints of the job, the moments, the rules, then the rest by name", () => {
    const paths = ["cli/**"]
    const many = [
        ...Array.from({ length: 12 }, (_, at) => truth(`rule-${String(at)}`, { paths })),
        ...Array.from({ length: 4 }, (_, at) => truth(`moment-${String(at)}`, { paths }, "moment")),
    ]
    const said = (sayTruths({ contexts: "/h/contexts", holdings: holdingsFor({ constraints: [job("harness", paths)], truths: many }, "cli/a.ts", "") }) ?? "").split("\n")
    assert.ok(said.length <= 10, `${String(said.length)} lines`)
    assert.deepEqual(said.slice(1, 5), ["- constraints/harness.yaml: what must be known before you do harness", "- moment-0.yaml: What of moment-0?", "- moment-1.yaml: What of moment-1?", "- rule-0.yaml: What of rule-0?"])
    assert.match(said.at(-1) ?? "", /^Also: moment-2, moment-3, rule-4, rule-5, rule-6, rule-7 and 4 more\.$/)
    assert.equal(sayTruths({ contexts: "/h/contexts", holdings: [] }), undefined)
})

void test("an app's file is judged by the harness that runs, a harness's by its own tree, a file of no declared tree by none", () => {
    const base = mkdtempSync(join(tmpdir(), "truth-paths-"))
    const put = (path: string, content: string): void => {
        mkdirSync(join(base, path, ".."), { recursive: true })
        writeFileSync(join(base, path), content)
    }
    try {
        put("harness/hfs.json", '{ "kind": "runtime" }')
        put("app/hfs.json", '{ "kind": "app" }')
        const at = (path: string, text = ""): string[] => truthsOfEdit(join(base, path), text, runtimeRoot()).holdings.map((one) => one.name)
        assert.ok(at("app/package.json", '"starci-harness": "1.0.27"').includes("update/app/take-version"))
        assert.deepEqual(at("app/be/src/main.ts", "@starci/bus"), ["constraints/back-end"])
        assert.deepEqual(at("harness/cli/src/main.ts"), [], "that harness has no contexts, and another one's do not speak for it")
        assert.deepEqual(at("elsewhere/package.json", "starci-harness"), [])
    } finally {
        rmSync(base, { recursive: true, force: true })
    }
})

/** Real paths of this repository: the text of an edit and the truths its editor has to see among those shown. */
const REAL: readonly { readonly path: string; readonly text: string; readonly shown: readonly string[] }[] = [
    { path: "packages/grammar/src/core/composite/SurfaceCard/index.tsx", text: "export const SurfaceCard = () => null", shown: ["grammar/role/card"] },
    { path: "packages/grammar/src/core/look-surfaces.css", text: ".starci-core-surface-card { box-shadow: none }", shown: ["update/grammar/change-look", "grammar/role/card"] },
    { path: "packages/grammar/src/offset-pop/components-forms.css", text: ".starci-core-button { box-shadow: 4px 4px 0 }", shown: ["update/grammar/change-look", "grammar/offset-pop/look/button.kind"] },
    { path: "packages/grammar/package.json", text: '"version": "0.64.3"', shown: ["update/grammar/release"] },
    { path: "packages/grammar/src/stories/Button.stories.tsx", text: "export default {}", shown: ["update/grammar/prove-and-review"] },
    { path: "cli/src/command/host/guard.ts", text: "flags: {}", shown: ["update/harness/add-command-or-flag"] },
    { path: "cli/src/core/release/gate.ts", text: "", shown: ["constraints/change-harness", "update/harness/change-code"] },
    { path: ".config.example/telegram.yaml", text: "", shown: ["update/harness/change-shared-state"] },
    { path: "contexts/hfs/rules.yaml", text: "", shown: ["update/harness/change-rule"] },
    { path: "contexts/ui/pick/state/chip.choose.role.yaml", text: "", shown: ["constraints/change-harness", "update/harness/write-a-truth"] },
    { path: "README.md", text: "", shown: [] },
]

void test("an editor of this repository is shown the truths of the file, in ten lines at most", () => {
    for (const { path, text, shown } of REAL) {
        const edit = truthsOfEdit(join(runtimeRoot(), path), text, runtimeRoot())
        const said = sayTruths(edit) ?? ""
        const files = shown.map((id) => edit.holdings.find((one) => one.name === id)?.file ?? `no truth ${id}`)
        for (const file of files) assert.ok(said.includes(`- ${file}:`), `${path} shows ${file}\n${said}`)
        assert.ok(said.split("\n").length <= 10, `${path}: ${said}`)
        if (shown.length === 0) assert.equal(said, "", path)
    }
})
