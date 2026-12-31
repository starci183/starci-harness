/**
 * Twin tests for the Fragment law and for the exemption every other Grammar rule gives a Fragment subtree.
 *
 *   node --test src/boundary/fragment.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, plainTester } from "../../../../eslint-canon-fe/fixtures/tester.ts"
import { rules as fragmentRules } from "./fragment.ts"
import { rules as grammarBoundaryRules } from "./grammar-boundary.ts"

const BLOCK = at("apps/web/src/components/blocks/Runs/component.tsx")
const IMPORTS = "import { Fragment, SurfaceCard } from \"@starci/grammar/core\"\n"
const rules = { ...fragmentRules, ...grammarBoundaryRules }
const rule = (name: string) => {
  const found = rules[name]
  assert.ok(found, `${name} is published`)
  return found
}

test("nothing inside Fragment is reported by a Grammar rule; outside it every rule stays", () => {
  assert.doesNotThrow(() => plainTester().run("no-raw-structural-element", rule("no-raw-structural-element"), {
    valid: [
      { filename: BLOCK, code: IMPORTS + "export const A = () => <Fragment reason=\"art\"><div><span /><ul /><table /></div></Fragment>" },
      { filename: BLOCK, code: IMPORTS + "import * as G from \"@starci/grammar/core\"\nexport const A = () => <G.Fragment reason=\"art\"><h1>t</h1></G.Fragment>" },
    ],
    invalid: [
      { filename: BLOCK, code: IMPORTS + "export const A = () => <span />", errors: [{ messageId: "raw" }] },
      { filename: BLOCK, code: IMPORTS + "export const A = () => <div><Fragment reason=\"art\"><span /></Fragment><span /></div>", errors: [{ messageId: "raw" }] },
      // React's Fragment and <> open no region
      { filename: BLOCK, code: "import { Fragment } from \"react\"\nexport const A = () => <Fragment><span /></Fragment>", errors: [{ messageId: "raw" }] },
      { filename: BLOCK, code: "export const A = () => <><span /></>", errors: [{ messageId: "raw" }] },
      // a component of the same name that the Grammar does not export opens no region
      { filename: BLOCK, code: "const Fragment = (p: { readonly children?: unknown }) => <>{p.children}</>\nexport const A = () => <Fragment><span /></Fragment>", errors: [{ messageId: "raw" }] },
    ],
  }))
})

test("fragment-css-import: a Fragment stylesheet is imported only by a module that renders a Grammar Fragment, or by the root layout for the sheet beside it", () => {
  const ROUTE = at("apps/web/src/components/blocks/Runs/Runs.tsx")
  const LAYOUT = at("apps/web/src/app/layout.tsx")
  const GRAMMAR_ALIAS = "import { Fragment as GrammarFragment } from \"@starci/grammar/core\"\n"
  assert.doesNotThrow(() => plainTester().run("fragment-css-import", rule("fragment-css-import"), {
    valid: [
      { filename: BLOCK, code: IMPORTS + "import \"./site-hero.fragment.css\"\nexport const A = () => <Fragment reason=\"hero art\"><div className=\"site-hero\" /></Fragment>" },
      // the alias a file that also needs React's Fragment writes
      { filename: BLOCK, code: "import { Fragment } from \"react\"\n" + GRAMMAR_ALIAS + "import \"./site-hero.fragment.css\"\nexport const A = () => <Fragment><GrammarFragment reason=\"art\" /></Fragment>" },
      { filename: BLOCK, code: "import * as G from \"@starci/grammar/core\"\nimport \"./site-hero.fragment.css?inline\"\nexport const A = () => <G.Fragment reason=\"art\" />" },
      // the shared sheet beside globals.css is loaded by the root layout
      { filename: LAYOUT, code: "import \"./globals.css\"\nimport \"./site.fragment.css\"\nexport default function Layout() { return null }" },
      // the root-segment layout of a localized app is `src/app/[locale]/layout.tsx`; the sheet is the one in `src/app/`
      { filename: at("apps/web/src/app/[locale]/layout.tsx"), code: "import \"../globals.css\"\nimport \"../site.fragment.css\"\nexport default function Layout() { return null }" },
      { filename: at("apps/web/src/app/[locale]/layout.tsx"), code: "import \"@/app/site.fragment.css\"\nexport default function Layout() { return null }" },
      // an ordinary stylesheet or a module that imports no fragment sheet is not this rule's business
      { filename: ROUTE, code: "import { x } from \"./x\"\nexport const A = () => null" },
      ...["./site.css", "./card.module.css", "./fragment.css", "./x.fragment.css.map"].map((sheet) => ({ filename: ROUTE, code: `import "${sheet}"` })),
    ],
    invalid: [
      { filename: ROUTE, code: "import \"./site-hero.fragment.css\"\nexport const A = () => <div />", errors: [{ messageId: "owner" }] },
      // React's Fragment and <> open no region
      { filename: ROUTE, code: "import { Fragment } from \"react\"\nimport \"./site-hero.fragment.css\"\nexport const A = () => <Fragment><div /></Fragment>", errors: [{ messageId: "owner" }] },
      { filename: ROUTE, code: "import \"./site-hero.fragment.css\"\nexport const A = () => <><div /></>", errors: [{ messageId: "owner" }] },
      // the root layout loads only the sheet beside it, not one of another folder
      { filename: LAYOUT, code: "import \"../components/site/site-hero.fragment.css\"\nexport default function Layout() { return null }", errors: [{ messageId: "owner" }] },
      // a localized layout may not reach a sheet of another folder, nor load one from the wrong depth
      { filename: at("apps/web/src/app/[locale]/layout.tsx"), code: "import \"./site.fragment.css\"\nexport default function Layout() { return null }", errors: [{ messageId: "owner" }] },
      { filename: at("apps/web/src/app/[locale]/layout.tsx"), code: "import \"../../components/site/site-hero.fragment.css\"\nexport default function Layout() { return null }", errors: [{ messageId: "owner" }] },
      // a layout deeper in the tree is no root layout
      { filename: at("apps/web/src/app/(site)/layout.tsx"), code: "import \"./site.fragment.css\"\nexport default function Layout() { return null }", errors: [{ messageId: "owner" }] },
      { filename: ROUTE, code: "export const load = () => import(\"./site-hero.fragment.css\")", errors: [{ messageId: "owner" }] },
    ],
  }))
})
