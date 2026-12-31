// The in-page measure on a fixture page, in a real browser: a scoped count, an accessible name through aria-labelledby, and a size
// under a press scale. Skipped where no Chromium is installed (name one with STARCI_BROWSER).
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { defaultContract } from "./dna-rules.js"
import { findBrowser } from "./dna-browser.js"
import { checkDnaVerb } from "./dna.js"
import type { LawRow } from "./dna.js"

const browser = ((): string | undefined => {
    try {
        return findBrowser(undefined)
    } catch {
        return undefined
    }
})()

/** A law file: its name, and its text. */
type LawFile = readonly [id: string, text: string]
const law = (id: string, role: string, sentence: string, measure: string): LawFile => [id, `ask: What holds?\nanswer: ${sentence}\ndata:\n  role: ${role}\n  measure: ${measure}\n  owner: fixture\n`]

/** Measures one page against the given laws, each a file of a contract's law/. */
const measured = async (laws: readonly LawFile[], page: string): Promise<readonly LawRow[]> => {
    const folder = mkdtempSync(join(tmpdir(), "starci-dna-measure-"))
    mkdirSync(join(folder, "law"), { recursive: true })
    mkdirSync(join(folder, "role"), { recursive: true })
    writeFileSync(join(folder, "thresholds.yaml"), "ask: Which number?\ndata: {}\n")
    for (const [id, text] of laws) {
        writeFileSync(join(folder, "law", `${id}.yaml`), text)
        const role = /^ {2}role: (.+)$/m.exec(text)?.[1] ?? "root"
        writeFileSync(join(folder, "role", `${role}.yaml`), `ask: What is ${role}?\ndata: { title: ${role}, renderers: [X] }\n`)
    }
    writeFileSync(join(folder, "index.html"), page)
    const context = { cwd: folder, tree: "none" as const, treeRoot: undefined, verbs: [], json: false, progress: (): void => undefined, call: () => () => Promise.reject(new Error("this spec calls no command")) }
    const result = await checkDnaVerb.run(context, { target: folder, storybook: undefined, url: undefined, stories: undefined, shard: undefined, browser: undefined, timeout: "60", out: undefined, contract: folder, widths: "1280", routes: "index.html" })
    assert.deepEqual(result.data.problems, [], "every theme of the page was measured")
    return result.data.laws
}

const LAWS = [
    law("DNA-COMMON-FIXTURE-SCOPED-COUNT", "tabs", "Each scope holds exactly one indicator.", "{ kind: count, scope: '[data-component=\"Tabs\"]', select: '.tabs__indicator', op: \"=\", value: 1 }"),
    law("DNA-COMMON-FIXTURE-NAMED", "dialog", "A dialog named by a labelled trigger has a name.", "{ kind: a11y, select: 'document [role=\"dialog\"]', metric: name, op: set }"),
    law("DNA-COMMON-FIXTURE-SIZE", "button", "A pressed button is as tall as the layout gives it.", "{ kind: box, select: '[data-component=\"Button\"]', metric: height, op: \"=\", value: 40px }"),
]

const PAGE = [
    "<!doctype html><html><body>",
    "<div data-grammar-family=\"core\" class=\"grammar-common-root\">",
    "<div data-component=\"Tabs\"><div class=\"tabs__indicator\"></div></div>",
    "<div data-component=\"Tabs\"><div class=\"tabs__indicator\"></div></div>",
    "<button id=\"opener\" aria-label=\"Open the menu\" aria-expanded=\"true\"><svg width=\"8\" height=\"8\"></svg></button>",
    "<div role=\"dialog\" aria-labelledby=\"opener\"></div>",
    "<button data-component=\"Button\" style=\"display:block;height:40px;width:80px;transform:scale(0.97)\">Go</button>",
    "</div></body></html>",
].join("\n")

void test("check dna counts inside the root a scope stands in, names a dialog by its trigger's aria-label and reads the layout size", { skip: browser === undefined }, async () => {
    const laws = await measured(LAWS, PAGE)
    for (const row of laws) assert.equal(row.status, "green", `${row.id}: ${String(row.broken)} of ${String(row.evaluated)} broken`)
    assert.equal(laws.length, 3)
})

// DNA-COMMON-ONE-PRIMARY-PER-REGION, read from the law this harness ships: one filled primary per region, a nested region counting its own.
const REGION = "DNA-COMMON-ONE-PRIMARY-PER-REGION"
const REGION_LAW: LawFile = [REGION, readFileSync(join(defaultContract(), "law", `${REGION}.yaml`), "utf8")]

const button = (variant: string, label: string): string => `<button data-component="Button" data-grammar-variant="${variant}">${label}</button>`

const REGION_PASSING = [
    "<!doctype html><html><body><div data-grammar-family=\"core\" class=\"grammar-common-root\">",
    `<header data-component="PageHeader">${button("primary", "Create")}${button("border", "Export")}</header>`,
    `<section data-component="SurfaceCard">${button("primary", "Approve")}${button("border", "Reject")}${button("danger", "Delete")}`,
    `<section data-component="Section">${button("primary", "Save")}</section></section>`,
    "</div></body></html>",
].join("\n")

const REGION_FAILING = [
    "<!doctype html><html><body><div data-grammar-family=\"core\" class=\"grammar-common-root\">",
    `<section data-component="Section">${button("primary", "Approve")}${button("primary", "Send")}</section>`,
    "</div></body></html>",
].join("\n")

void test("one filled primary per region: a card, its nested section and the page head each keep one, border and danger never count", { skip: browser === undefined }, async () => {
    const laws = await measured([REGION_LAW], REGION_PASSING)
    assert.equal(laws.length, 1)
    assert.equal(laws[0]?.id, "DNA-COMMON-ONE-PRIMARY-PER-REGION")
    assert.equal(laws[0].evaluated, 6, "the page head, the card and its section are each counted, in both themes")
    assert.equal(laws[0].status, "green", `${String(laws[0].broken)} of ${String(laws[0].evaluated)} broken`)
})

void test("two filled primaries in one Section fail, naming the region and the fix", { skip: browser === undefined }, async () => {
    const laws = await measured([REGION_LAW], REGION_FAILING)
    const row = laws[0]
    assert.ok(row)
    assert.equal(row.status, "red")
    assert.match(row.examples[0]?.path ?? "", /data-component="Section"/)
    assert.equal(row.owner, "ui/structure/action/primary-count", "the red law sends the reader to the truth that says how to mend it")
})

// A round-role radius law as a fixture (the shipped ICON-TILE-ROUND law is retired to its self-story): the round role is a share of the box (50%), so a tile is
// judged by the px its own box gives, whatever the node around it measures; a square tile still fails.
const TILE_LAW = law("DNA-COMMON-ICON-TILE-ROUND", "avatar", "Every IconTile is round, identity tiles and status marks alike.", "{ kind: style, select: '.starci-core-icon-tile', metric: radius, op: \"=\", value: { token: --grammar-radius-round } }")

const tilePage = (radius: string): string =>
    [
        "<!doctype html><html><body><div data-grammar-family=\"core\" class=\"grammar-common-root\" style=\"--grammar-radius-round:50%\">",
        // A wide positioned node around a 40px tile: 50% of the node would be 97px, the tile's own half is 20.
        "<div style=\"position:relative;width:194px\"><span>",
        `<span data-component="IconTile" class="starci-core-icon-tile" style="display:inline-block;width:40px;height:40px;border-radius:${radius}"></span>`,
        "</span></div></div></body></html>",
    ].join("\n")

void test("a round IconTile (50%) in a wide node is green, in px as well as in a share", { skip: browser === undefined }, async () => {
    for (const radius of ["50%", "20px"]) {
        const laws = await measured([TILE_LAW], tilePage(radius))
        assert.equal(laws[0]?.id, "DNA-COMMON-ICON-TILE-ROUND")
        assert.equal(laws[0].evaluated, 2, "both themes are measured")
        assert.equal(laws[0].status, "green", `${radius}: ${String(laws[0].broken)} of ${String(laws[0].evaluated)} broken`)
    }
})

void test("a square or rounded-rect IconTile still fails the round law", { skip: browser === undefined }, async () => {
    for (const radius of ["0", "8px", "12px"]) {
        const laws = await measured([TILE_LAW], tilePage(radius))
        assert.equal(laws[0]?.status, "red", `${radius} must be red`)
        assert.equal(laws[0].broken, 2)
    }
})

// A unitless token (the faded opacity) is compared as the number it is, never as a length: a faded frame is green, a frame at full opacity red.
const FADED_LAW = law("DNA-COMMON-FADED-FIXTURE", "workflow-graph", "A dimmed frame fades to the faded opacity.", "{ kind: style, select: '.frame', metric: opacity, op: \"=\", value: { token: --grammar-opacity-faded } }")

const fadedPage = (opacity: string): string =>
    `<!doctype html><html><body><div data-grammar-family="core" class="grammar-common-root" style="--grammar-opacity-faded:0.45"><div class="frame" style="opacity:${opacity}">x</div></div></body></html>`

void test("a unitless opacity token is measured as its number: faded is green, full opacity is red", { skip: browser === undefined }, async () => {
    const green = await measured([FADED_LAW], fadedPage("0.45"))
    assert.equal(green[0]?.status, "green", `${String(green[0]?.broken)} broken`)
    const red = await measured([FADED_LAW], fadedPage("1"))
    assert.equal(red[0]?.status, "red")
})
