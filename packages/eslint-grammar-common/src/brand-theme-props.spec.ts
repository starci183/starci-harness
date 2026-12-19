import assert from "node:assert/strict"
import test from "node:test"
import { Linter } from "eslint"
import tsParser from "@typescript-eslint/parser"
import { rules as brandThemePropsRules } from "./brand-theme-props.ts"
import { commonGrammarConfig } from "./index.ts"

const FILE = "apps/web/src/features/theme/ThemeShell.tsx"
const TEST_HFS = {
  repoRoot: "/repo",
  profile: "fe" as const,
  grammar: "core" as const,
  slotOf: () => "fe.components",
  tierOf: () => "feature",
}

const runRule = (code: string, filename = FILE): readonly Linter.LintMessage[] => {
  const linter = new Linter()
  return linter.verify(
    code,
    [
      {
        files: ["**/*.{ts,tsx}"],
        languageOptions: {
          parser: tsParser,
          ecmaVersion: "latest",
          sourceType: "module",
          parserOptions: { ecmaFeatures: { jsx: true } },
        },
        settings: { starci: { hfs: TEST_HFS } },
        plugins: { "starci-grammar": { rules: brandThemePropsRules } },
        rules: { "starci-grammar/brand-theme-props": "error" },
      },
    ],
    filename,
  )
}

test("brand-theme-props: allows BrandTheme with accent, scope, mode, key, and children", () => {
  const messages = runRule(`
    export const A = () => (
      <BrandTheme key="k" accent="#7547ff" scope="subtree" mode="dark">
        <div />
      </BrandTheme>
    )
    export const B = () => <Grammar.BrandTheme accent={null} scope="document" />
  `)
  assert.deepEqual(messages, [])
})

test("brand-theme-props: refuses retired surface props and unknown props on BrandTheme and ns.BrandTheme", () => {
  const retired = [
    'sectionDividers="hairline"',
    'scheduleToday="surface"',
    'fieldRingTone="accent-halo"',
    'fieldRingWeight="wide"',
    'controlPlate="surface"',
    'quoteSurface="transparent"',
    'quoteEdge="rule"',
    'className="custom"',
    'style={{ color: "red" }}',
  ]
  for (const attr of retired) {
    const direct = runRule(`export const A = () => <BrandTheme accent="#7547ff" ${attr} />`)
    assert.equal(direct.length, 1, `expected 1 error for ${attr}`)
    assert.equal(direct[0]?.messageId, "forbiddenProp")

    const member = runRule(`export const B = () => <UI.BrandTheme ${attr} />`)
    assert.equal(member.length, 1, `expected 1 error for UI.BrandTheme ${attr}`)
    assert.equal(member[0]?.messageId, "forbiddenProp")
  }
})

test("brand-theme-props: refuses JSX spread attributes on BrandTheme", () => {
  const messages = runRule(`
    export const A = (props: Record<string, unknown>) => <BrandTheme accent="#7547ff" {...props} />
  `)
  assert.equal(messages.length, 1)
  assert.equal(messages[0]?.messageId, "spreadProp")
})

test("brand-theme-props: refuses writing public or private Grammar custom properties in JSX style", () => {
  const messages = runRule(`
    import type { CSSProperties } from "react"
    export const A = () => (
      <>
        <div style={{ "--accent": "#ff0000", "--surface": "#ffffff", "--radius": "4px" } as CSSProperties} />
        <div style={{ "--info-soft": "#eef", "--grammar-row-gap": "1rem", "--starci-core-track": "#000", "--offset-pop-shadow": "none" } as CSSProperties} />
      </>
    )
  `)
  assert.equal(messages.length, 7)
  assert.ok(messages.every((m) => m.messageId === "grammarToken"))
})

test("brand-theme-props: refuses .style.setProperty writing any Grammar-owned custom property", () => {
  const messages = runRule(`
    export const apply = (el: HTMLElement) => {
      el.style.setProperty("--accent", "#ff0000")
      el.style.setProperty("--surface-secondary", "#111")
      el.style.setProperty("--radius", "0px")
      el.style.setProperty("--grammar-page-inset", "1.5rem")
      el.style.setProperty("--starci-core-field-ring", "#fff")
      el.style.setProperty("--offset-pop-control-radius", "0px")
      document.documentElement.style.setProperty("--font-sans", "Arial")
    }
  `)
  assert.equal(messages.length, 7)
  assert.ok(messages.every((m) => m.messageId === "grammarToken"))
})

test("brand-theme-props: allows app-local custom properties and non-token style properties", () => {
  const messages = runRule(`
    import type { CSSProperties } from "react"
    export const A = (el: HTMLElement) => {
      el.style.setProperty("--row-index", "3")
      el.style.setProperty("--nivo-agent-blue-soft", "#eef")
      return <div style={{ "--row-index": 3, "--card-offset": "8px", opacity: 1 } as CSSProperties} />
    }
  `)
  assert.deepEqual(messages, [])
})

test("brand-theme-props: stays active inside <Fragment> bodies in commonGrammarConfig", () => {
  const hfs = TEST_HFS
  const config = commonGrammarConfig({ hfs })
  const block = config[0]
  assert.ok(block)
  assert.ok(block.plugins)
  assert.equal(block.rules?.["starci-grammar/brand-theme-props"], "error")

  const linter = new Linter()
  const messages = linter.verify(
    `
      export const A = () => (
        <Fragment reason="external: demo">
          <BrandTheme sectionDividers="hairline" />
          <div style={{ "--accent": "#ff0000" } as React.CSSProperties} />
        </Fragment>
      )
    `,
    [
      {
        files: ["**/*.{ts,tsx}"],
        languageOptions: {
          parser: tsParser,
          ecmaVersion: "latest",
          sourceType: "module",
          parserOptions: { ecmaFeatures: { jsx: true } },
        },
        settings: { starci: { hfs } },
        plugins: block.plugins,
        rules: { "starci-grammar/brand-theme-props": "error" },
      },
    ],
    FILE,
  )
  assert.equal(messages.length, 2)
  assert.deepEqual(messages.map((m) => m.messageId), ["forbiddenProp", "grammarToken"])
})
