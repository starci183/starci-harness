// The assembler of the design canvas (skills/design/kit/build.mjs) shows a screen in the colours the app ships: a brand file sets only what differs from the
// theme, so HeroUI's variables and then the Grammar theme the app's stylesheet imports go in front of tokens.css (contexts/app/brand.md). The Grammar's
// sheets are its own; HeroUI's is written here, as the CLI is tested without the Grammar's dependencies installed.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url))
const GRAMMAR = join(ROOT, "packages", "grammar")
const HEROUI = ":root, .light {\n  --border: oklch(90% 0.004 286.32);\n}\n.dark {\n  --border: oklch(28% 0.006 286.033);\n}\n"
const BRAND = ":root, .light, .dark {\n  --accent: teal;\n}\n"
const PAGE = '<section class="page" id="items-list" data-pid="items/list" data-title="Items"><p style="border-color:var(--border)">Item</p></section>\n'

/** An app whose web app imports `sheets` of the Grammar, with one drawn page; `installed` puts the Grammar's stylesheets where an install does. */
const appWith = (sheets: string[], installed = true): string => {
    const root = mkdtempSync(join(tmpdir(), "canvas-kit-"))
    const write = (file: string, text: string): void => {
        mkdirSync(dirname(join(root, file)), { recursive: true })
        writeFileSync(join(root, file), text)
    }
    const grammar = sheets.map((sheet) => `@import "@starci/grammar/${sheet}";\n`).join("")
    write("fe/apps/web/src/app/globals.css", `@import "tailwindcss";\n${grammar}@import "../modules/brand/brand.css";\n`)
    write(".starcistacks/canvas/tokens.css", BRAND)
    write(".starcistacks/canvas/canvas.css", ".board { display: grid }\n")
    write(".starcistacks/canvas/pages/01-items-list.html", PAGE)
    if (installed) {
        const target = join(root, "node_modules", "@starci", "grammar")
        cpSync(join(GRAMMAR, "package.json"), join(target, "package.json"))
        cpSync(join(GRAMMAR, "src"), join(target, "dist"), { recursive: true, filter: (file) => !/\.[a-z]+$/.test(file) || file.endsWith(".css") })
        write("node_modules/@heroui/styles/package.json", JSON.stringify({ name: "@heroui/styles", exports: { "./themes/default/variables.css": "./dist/themes/default/variables.css" } }))
        write("node_modules/@heroui/styles/dist/themes/default/variables.css", HEROUI)
    }
    return root
}

const assemble = (root: string): { status: number | null, error: string, page: string | null } => {
    const cwd = join(root, ".starcistacks", "canvas")
    const run = spawnSync(process.execPath, [join(ROOT, "skills", "design", "kit", "build.mjs"), "app", "Items"], { cwd, encoding: "utf8", windowsHide: true })
    const out = join(cwd, "app-design.html")
    return { status: run.status, error: run.stderr, page: existsSync(out) ? readFileSync(out, "utf8") : null }
}

const bare = (sheet: string): string => sheet.replaceAll(/\/\*[\s\S]*?\*\//g, "")

/** The declarations a theme sheet makes in one mode: the body of the rule whose selectors name `mode`, line by line. */
const declared = (family: string, mode: "light" | "dark"): string[] => {
    const sheet = bare(readFileSync(join(GRAMMAR, "src", family, "theme.css"), "utf8"))
    const body = [...sheet.matchAll(/([^{};]*)\{([^{}]*)\}/g)].find(([, selectors]) => selectors?.includes(`[data-theme="${mode}"]`))?.[2] ?? ""
    return body.split(";").map((line) => line.trim()).filter((line) => line.startsWith("--"))
}

for (const family of ["core", "offset-pop"]) {
    void test(`the assembled canvas sets every token of the ${family} theme the app imports, before the brand's`, () => {
        const { status, error, page } = assemble(appWith([`${family}/theme.css`, `${family}/styles.css`]))
        assert.equal(status, 0, error)
        const css = bare(page ?? "")
        const light = declared(family, "light")
        assert.ok(light.length > 0, "the theme sheet sets tokens of its own")
        assert.deepEqual(light.filter((line) => !css.includes(line)), [], "these tokens of the theme are missing")
        assert.match(css, /--accent-soft:/, "the tones that come with the family's stylesheet are there")
        assert.match(css, /--border: oklch/, "the neutrals are HeroUI's")
        assert.ok(css.indexOf("--border: oklch") < css.indexOf(light[0] ?? ""), "HeroUI's variables are written before the family's theme")
        assert.ok(css.indexOf(light[0] ?? "") < css.indexOf("--accent: teal"), "the brand is written after the theme")
    })
}

void test("a canvas is always light: nothing of the theme's dark half reaches it", () => {
    const { page } = assemble(appWith(["core/theme.css", "core/styles.css"]))
    const css = bare(page ?? "")
    const light = new Set(declared("core", "light"))
    assert.deepEqual(declared("core", "dark").filter((line) => !light.has(line) && css.includes(line)), [])
    assert.match(css, /--default-border: var\(--border\)/, "a rule both modes share stays")
})

void test("an app that imports no theme gets none: its brand file sets its colours itself", () => {
    const { status, error, page } = assemble(appWith(["common.css"]))
    assert.equal(status, 0, error)
    assert.doesNotMatch(bare(page ?? ""), /--border:/)
})

void test("a Grammar the app imports and has not installed is refused by name, and nothing is written", () => {
    const { status, error, page } = assemble(appWith(["core/theme.css"], false))
    assert.equal(status, 1)
    assert.deepEqual(error.trim().split("\n").map((line) => line.replace(/, which.*/, "")), ["fe/apps/web/src/app/globals.css imports @starci/grammar/core/theme.css"])
    assert.equal(page, null)
})
