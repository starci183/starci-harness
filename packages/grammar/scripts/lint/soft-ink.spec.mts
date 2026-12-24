/*
 * A status stands on grounds it does not paint: a filled chip, a toned row. The ground declares its ink (`--starci-core-soft-ink`) and every
 * InlineStatus tone reads it first; a check that looks at one selector cannot see this, the two halves are pinned here.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import postcss from "postcss"

const rules = (css: string) => {
    const found: Array<{ selector: string; declarations: Array<readonly [string, string]> }> = []
    postcss.parse(css).walkRules((rule) => {
        const declarations: Array<readonly [string, string]> = []
        rule.each((node) => { if (node.type === "decl") declarations.push([node.prop, node.value]) })
        found.push({ selector: rule.selector, declarations })
    })
    return found
}
const deafTones = (css: string) => rules(css)
    .filter((rule) => /\.starci-core-(inline-status|text)\[data-tone="(accent|info|success|warning|danger|pink|neutral)"\]$/.test(rule.selector.trim()))
    .filter((rule) => rule.declarations.some(([prop, value]) => prop === "color" && !value.startsWith("var(--starci-core-soft-ink,")))
    .map((rule) => rule.selector.trim())
const silentGrounds = (css: string) => rules(css)
    .filter((rule) => /\[data-ground-tone="[a-z]+"\]/.test(rule.selector))
    .filter((rule) => rule.declarations.some(([, value]) => /-soft-foreground\)/.test(value)))
    .filter((rule) => !rule.declarations.some(([prop]) => prop === "--starci-core-soft-ink"))
    .map((rule) => rule.selector)

const read = (file: string) => readFileSync(new URL(`../../src/common/${file}`, import.meta.url), "utf8")
const styles = read("styles.css")

test("every InlineStatus and Text tone reads the ink of the ground first", () => {
    assert.deepEqual(deafTones(styles), [])
})

test("a filled Badge and a toned row declare their ink; a neutral Badge resets it", () => {
    const badge = rules(styles).filter((rule) => rule.selector.startsWith('[data-component="Badge"]'))
    const ink = badge.flatMap((rule) => rule.declarations.filter(([prop]) => prop === "--starci-core-soft-ink").map(([, value]) => `${rule.selector} ${value}`))
    assert.deepEqual(ink, ['[data-component="Badge"][data-tier="leaf"]:not([data-tone="muted"]) currentcolor', '[data-component="Badge"][data-tier="leaf"][data-tone="neutral"] initial'])
    assert.deepEqual(silentGrounds(read("components-navigation.css")), [])
})

test("red: a tone that paints itself on any ground, and a toned ground that keeps its ink to itself", () => {
    assert.equal(deafTones('.starci-core-inline-status[data-tone="success"] { color: var(--success); }').length, 1)
    assert.equal(silentGrounds('.row[data-ground-tone="danger"] { --_row-ground-ink: var(--danger-soft-foreground); }').length, 1)
})
