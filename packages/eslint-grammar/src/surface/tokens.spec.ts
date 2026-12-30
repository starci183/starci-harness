/** Behavioral witnesses for the StarCi scale and theme-token rules. */
// proves: FE_STYLE_TOKEN_ONLY
import assert from "node:assert/strict"
import test from "node:test"
import { Linter, RuleTester } from "eslint"
import tsParser from "@typescript-eslint/parser"
import { hfsFromDeclaration } from "../shared/hfs.ts"
import { at, FE_DECLARATION, slotTester } from "../../../eslint-canon-fe/fixtures/typed/tester.ts"
import { appDeclaration } from "../../../eslint-canon-be/fixtures/app.ts"
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { crossFileInputs } from "../lib/cross-file-inputs.ts"
import { noFractionalStep, noUnresolvedTokenClass, rules } from "./tokens.ts"

const tester = slotTester()
const LEAF = at("apps/web/src/components/leaves/Text/index.tsx")
const CLASS_NAMES = at("apps/web/src/components/leaves/Text/classNames.ts")

test("every rule this law declares is exported under its published name", () => {
  for (const [name, rule] of Object.entries(rules)) {
    assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
  }
})

test("a fractional step is off the ladder, wherever it is written", () => {
  tester.run("no-fractional-step", noFractionalStep, {
    valid: [
      // a file under a src folder that no product slot owns is not judged (the machine's HFS_SLOT_UNDECLARED covers it)
      { filename: at("apps/web/src/lib/x.ts"), code: "const G = \"gap-1.5\"" },
      // a script is not product source
      { filename: at("scripts/x.ts"), code: "const G = \"gap-1.5\"" },
      { filename: LEAF, code: "const G = \"inline-flex items-center gap-2\"" },
      { filename: LEAF, code: "const E = () => <p className=\"gap-3 p-4\" />" },
      // a decimal that is not a measurement
      { filename: LEAF, code: "const RATIO = \"1.5\"" },
    ],
    invalid: [
      // a shared package's layer folder is product source
      { filename: at("packages/app-ui/src/leaves/Text/index.tsx"), code: "const E = () => <p className=\"gap-1.5\" />", errors: [{ messageId: "fractional" }] },
      // markup
      { filename: LEAF, code: "const E = () => <p className=\"gap-1.5\" />", errors: [{ messageId: "fractional" }] },
      // the shape that hid from every earlier version: a module constant
      { filename: LEAF, code: "const GLUE = \"inline-flex items-center gap-1.5\"", errors: [{ messageId: "fractional" }] },
      { filename: LEAF, code: "const CARET = \"size-3.5 shrink-0\"", errors: [{ messageId: "fractional" }] },
      // and an entry's class array
      {
        filename: CLASS_NAMES,
        code: "const C = { x: { classes: [\"flex\", \"py-1.5\"] } }",
        errors: [{ messageId: "fractional" }],
      },
    ],
  })
})

/** A repository whose stylesheet defines ONE container token, built fresh for this run. */
const themedRoot = () => {
  const root = mkdtempSync(join(tmpdir(), "starci-tokens-")).replace(/\\/g, "/")
  mkdirSync(join(root, "apps/web/src/app"), { recursive: true })
  mkdirSync(join(root, "apps/web/src/modules/brand"), { recursive: true })
  mkdirSync(join(root, "apps/admin/src/app"), { recursive: true })
  writeFileSync(join(root, "apps/admin/src/app/globals.css"), "@theme {\n    --container-app-xs: 20rem;\n}\n", "utf8")
  writeFileSync(join(root, "apps/web/src/modules/brand/brand.css"), "@theme {\n    --container-app-md: 48rem;\n}\n", "utf8")
  writeFileSync(
    join(root, "apps/web/src/app/globals.css"),
    "@theme {\n    --container-app-sm: 40rem;\n    --max-height-rail: calc(100dvh - 7rem);\n}\n",
    "utf8",
  )
  return root
}

const THEMED = themedRoot()
test.after(() => rmSync(THEMED, { recursive: true, force: true }))

/** The typed-fixture declaration rooted at the themed repository, so its files classify by slot there. */
const themedTester = new RuleTester({
  languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } },
  settings: { starci: { hfs: hfsFromDeclaration(appDeclaration("fe", FE_DECLARATION), THEMED) } },
})

test("the token reader declares the two slots of just the file's app, even when absent", () => {
  const hfs = hfsFromDeclaration(appDeclaration("fe", FE_DECLARATION), THEMED)
  const input = crossFileInputs.find(({ rule }) => rule === "no-unresolved-token-class")
  for (const app of ["web", "admin"]) {
    const source = `apps/${app}/src/features/pages/Reader/component.tsx`
    assert.deepEqual(input?.targets?.(source, hfs).map((file) => file.replaceAll("\\", "/")), [
      `apps/${app}/src/app/globals.css`, `apps/${app}/src/modules/brand/brand.css`,
    ])
  }
  assert.deepEqual(input?.targets?.("packages/ui/src/index.ts", hfs), [])
})

test("a class naming a theme token is dead unless the theme defines it", () => {
  themedTester.run("no-unresolved-token-class", noUnresolvedTokenClass, {
    valid: [
      // The token exists, so the class means what it says.
      { filename: `${THEMED}/apps/web/src/features/pages/Reader/component.tsx`, code: 'const M = "mx-auto max-w-app-sm"' },
      { filename: `${THEMED}/apps/web/src/features/layouts/Rail/component.tsx`, code: 'const R = "max-h-rail overflow-y-auto"' },
      // the brand slot's stylesheet is part of the app's theme
      { filename: `${THEMED}/apps/web/src/features/pages/Reader/component.tsx`, code: 'const M = "max-w-app-md"' },
      // Tailwind's own scale, not a theme promise: nothing here is derivable from a variable name.
      { filename: `${THEMED}/apps/web/src/features/pages/Reader/component.tsx`, code: 'const S = "max-w-sm gap-4 text-muted"' },
      // Outside src, this is somebody else\'s rule to enforce.
      { filename: `${THEMED}/scripts/report.mjs`, code: 'const M = "max-w-app-xl"' },
      // A file under a src folder that no product slot owns is not product source (the old `/src/` test judged it).
      { filename: `${THEMED}/apps/web/src/lib/x.ts`, code: 'const M = "max-w-app-xl"' },
    ],
    invalid: [
      { filename: `${THEMED}/apps/web/src/features/pages/Reader/component.tsx`, code: String.raw`const M = "max-\u0077-app-xl"`, errors: [{ messageId: "unresolved" }] },
      { filename: `${THEMED}/apps/web/src/features/pages/Reader/component.tsx`, code: 'const M = <p className="max-&#119;-app-xl" />', errors: [{ messageId: "unresolved" }] },
      // another app has its own stylesheet: this one's token does not resolve there
      { filename: `${THEMED}/apps/admin/src/features/pages/Reader/component.tsx`, code: 'const M = "max-w-app-sm"', errors: [{ messageId: "unresolved" }] },
      {
        filename: `${THEMED}/apps/web/src/features/pages/Reader/component.tsx`,
        code: 'const M = "mx-auto max-w-app-xl"',
        errors: [{ messageId: "unresolved", data: { value: "max-w-app-xl", variable: "--container-app-xl" } }],
      },
      {
        filename: `${THEMED}/apps/web/src/features/layouts/Rail/component.tsx`,
        code: 'const R = "max-h-drawer"',
        errors: [{ messageId: "unresolved" }],
      },
    ],
  })
})

test(`\`fe-style-token-only\` enforces the Grammar scale and resolves declared theme tokens`, () => {
  const declaration = { ...appDeclaration("fe", FE_DECLARATION) }
  const hfs = hfsFromDeclaration(declaration, THEMED)
  const editionTester = new RuleTester({
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } },
    settings: { starci: { hfs } },
  })
  const filename = `${THEMED}/apps/web/src/components/leaves/Text/index.tsx`
  editionTester.run("no-fractional-step", noFractionalStep, {
    valid: [{ filename, code: 'const classes = "gap-2 p-4"' }],
    invalid: [{ filename, code: 'const classes = "gap-1.5"', errors: [{ messageId: "fractional" }] }],
  })
  editionTester.run("no-unresolved-token-class", noUnresolvedTokenClass, {
    valid: [{ filename, code: 'const classes = "max-w-app-sm"' }],
    invalid: [{ filename, code: 'const classes = "max-w-app-missing"', errors: [{ messageId: "unresolved" }] }],
  })
})

test("a process that stays answers from the theme as it stands now: a token added or taken away changes the verdict", (t) => {
  const root = themedRoot()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const hfs = hfsFromDeclaration(appDeclaration("fe", FE_DECLARATION), root)
  const linter = new Linter({ cwd: root })
  const verdicts = (): string[] => linter.verify('const M = "max-w-app-probe"', [{
    files: ["**/*.tsx"],
    plugins: { grammar: { rules: { "no-unresolved-token-class": noUnresolvedTokenClass } } },
    rules: { "grammar/no-unresolved-token-class": "error" },
    settings: { starci: { hfs } },
  }], { filename: join(root, "apps/web/src/features/pages/Reader/component.tsx") }).map((message) => message.messageId ?? message.message)
  const css = join(root, "apps/web/src/app/globals.css")
  const theme = "@theme {\n    --container-app-sm: 40rem;\n}\n"
  assert.deepEqual(verdicts(), ["unresolved"])
  writeFileSync(css, `${theme}@theme { --container-app-probe: 10rem; }\n`, "utf8")
  assert.deepEqual(verdicts(), [])
  writeFileSync(css, theme, "utf8")
  assert.deepEqual(verdicts(), ["unresolved"])
  // a stylesheet that is gone, and one that appears
  rmSync(css)
  writeFileSync(join(root, "apps/web/src/modules/brand/brand.css"), "@theme { --container-app-probe: 10rem; }\n", "utf8")
  assert.deepEqual(verdicts(), [])
  rmSync(join(root, "apps/web/src/modules/brand/brand.css"))
  assert.deepEqual(verdicts(), [], "no stylesheet at all promises nothing")
  writeFileSync(css, theme, "utf8")
  assert.deepEqual(verdicts(), ["unresolved"])
})
