/**
 * The Fragment region: no canon front-end law that judges markup, look or libraries reports anything in a Fragment subtree, an import
 * whose every use is there, or a same-file helper only Fragment renders; code outside it is judged as before.
 *
 *   node --test src/fragment.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, slotTester } from "../fixtures/typed/tester.ts"
import { rules } from "./index.ts"
import { fragmentOnlyConcern, isFragmentStylesheet } from "./fragment-libraries.ts"

const tester = slotTester()
const BLOCK = at("apps/web/src/components/blocks/Runs/component.tsx")
const GRAMMAR = "import { Fragment, SurfaceCard } from \"@starci/grammar/core\"\n"
const rule = (name: string) => {
  const found = rules[name]
  assert.ok(found, `${name} is published`)
  return found
}

test("no-arbitrary-value: anything inside Fragment, Grammar components included; outside it stays judged", () => {
  assert.doesNotThrow(() => tester.run("no-arbitrary-value", rule("no-arbitrary-value"), {
    valid: [
      { filename: BLOCK, code: GRAMMAR + "export const A = () => <Fragment reason=\"graph canvas\"><div className=\"w-[42rem]\"><SurfaceCard className=\"p-[3px]\" /></div></Fragment>" },
      { filename: BLOCK, code: GRAMMAR + "export const A = () => <Fragment reason=\"art\" />" },
      { filename: BLOCK, code: GRAMMAR + "import * as G from \"@starci/grammar/core\"\nexport const A = () => <G.Fragment reason=\"art\"><span className=\"p-[3px]\" /></G.Fragment>" },
      // the Grammar's Fragment under an alias, as a file that also needs React's Fragment writes it
      { filename: BLOCK, code: ["import { Fragment } from \"react\"", "import { Fragment as GrammarFragment } from \"@starci/grammar/core\"", "export const A = () => <Fragment><GrammarFragment reason=\"art\"><div className=\"w-[42rem]\" /></GrammarFragment></Fragment>"].join("\n") },
    ],
    invalid: [
      { filename: BLOCK, code: GRAMMAR + "export const A = () => <div className=\"w-[42rem]\" />", errors: [{ messageId: "length" }] },
      { filename: BLOCK, code: GRAMMAR + "export const A = () => <div><Fragment reason=\"art\" /><div className=\"w-[42rem]\" /></div>", errors: [{ messageId: "length" }] },
      // React's Fragment, imported under its own name or written <>, opens no region
      { filename: BLOCK, code: ["import { Fragment } from \"react\"", "export const A = () => <Fragment><div className=\"w-[42rem]\" /></Fragment>"].join("\n"), errors: [{ messageId: "length" }] },
      { filename: BLOCK, code: "export const A = () => <><div className=\"w-[42rem]\" /></>", errors: [{ messageId: "length" }] },
      // a component of the same name that is not the Grammar's opens no region
      { filename: BLOCK, code: "const Fragment = (props: { readonly children?: unknown }) => <>{props.children}</>\nexport const A = () => <Fragment><div className=\"w-[42rem]\" /></Fragment>", errors: [{ messageId: "length" }] },
    ],
  }))
})

test("fragment-only-library: a motion or graph library is imported only for use inside Fragment", () => {
  assert.doesNotThrow(() => tester.run("fragment-only-library", rule("fragment-only-library"), {
    valid: [
      // every use inside the region
      { filename: BLOCK, code: GRAMMAR + "import { motion } from \"motion/react\"\nexport const A = () => <Fragment reason=\"entrance motion\"><motion.div animate={{ opacity: 1 }} /></Fragment>" },
      // a same-file helper only the region renders
      { filename: BLOCK, code: GRAMMAR + "import { ReactFlow, useNodesState } from \"@xyflow/react\"\nconst Canvas = () => { const [nodes] = useNodesState([]); return <ReactFlow nodes={nodes} /> }\nexport const A = () => <Fragment reason=\"workflow graph\"><Canvas /></Fragment>" },
      // an exported node renderer is a thin wrapper over a private component (memo and forwardRef included), as an svg group or a div
      {
        filename: BLOCK,
        code: [
          GRAMMAR + "import { memo } from \"react\"",
          "import { Handle, useStore } from \"@xyflow/react\"",
          "const StepInner = memo(function StepInner() { const zoom = useStore((s) => s.transform[2]); return <Handle type=\"source\" position={zoom as never} /> })",
          "export const StepNode = () => <Fragment reason=\"workflow step node\"><g><StepInner /></g></Fragment>",
        ].join("\n"),
      },
      // a type carries no behaviour
      { filename: BLOCK, code: "import type { Node } from \"@xyflow/react\"\nexport type Item = Node" },
    ],
    invalid: [
      { filename: BLOCK, code: "import { motion } from \"framer-motion\"\nexport const A = () => <motion.div />", errors: [{ messageId: "library" }] },
      { filename: BLOCK, code: GRAMMAR + "import { motion } from \"motion/react\"\nexport const A = () => <div><motion.div /><Fragment reason=\"x\"><motion.div /></Fragment></div>", errors: [{ messageId: "library" }] },
      // the helper is also rendered outside the region
      { filename: BLOCK, code: GRAMMAR + "import { ReactFlow } from \"@xyflow/react\"\nconst Canvas = () => <ReactFlow />\nexport const A = () => <><Canvas /><Fragment reason=\"x\"><Canvas /></Fragment></>", errors: [{ messageId: "library" }] },
      // an exported helper can be rendered by any file
      { filename: BLOCK, code: GRAMMAR + "import { ReactFlow } from \"@xyflow/react\"\nexport const Canvas = () => <ReactFlow />\nexport const A = () => <Fragment reason=\"x\"><Canvas /></Fragment>", errors: [{ messageId: "library" }] },
      { filename: BLOCK, code: "import \"motion\"\nexport const A = () => null", errors: [{ messageId: "library" }] },
      { filename: BLOCK, code: "export const load = () => import(\"@xyflow/react\")", errors: [{ messageId: "library" }] },
    ],
  }))
})

test("fragment-only-library: the packages it names", () => {
  for (const name of ["motion", "motion/react", "motion/mini", "framer-motion", "framer-motion/dom"]) assert.equal(fragmentOnlyConcern(name), "motion", name)
  for (const name of ["@xyflow/react", "@xyflow/react/dist/style.css", "reactflow", "@reactflow/core"]) assert.equal(fragmentOnlyConcern(name), "graph", name)
  for (const name of ["react", "motion-utils-fake", "@heroui/react", "dayjs"]) assert.equal(fragmentOnlyConcern(name), null, name)
})

test("fe-stack-import: a forbidden library used only inside Fragment is not judged; used outside it is", () => {
  assert.doesNotThrow(() => tester.run("fe-stack-import", rule("fe-stack-import"), {
    valid: [{ filename: BLOCK, code: GRAMMAR + "import { useSpring } from \"@react-spring/web\"\nexport const A = () => <Fragment reason=\"spring\"><div style={useSpring({ opacity: 1 })} /></Fragment>" }],
    invalid: [{ filename: BLOCK, code: "import gsap from \"gsap\"\nexport const A = () => { gsap.to(\"a\", {}); return null }", errors: [{ messageId: "forbidden" }] }],
  }))
})

test("fragment-css-import: a Fragment stylesheet is imported only by a module that renders a Grammar Fragment, or by the root layout for the sheet beside it", () => {
  const ROUTE = at("apps/web/src/components/blocks/Runs/Runs.tsx")
  const LAYOUT = at("apps/web/src/app/layout.tsx")
  const GRAMMAR_ALIAS = "import { Fragment as GrammarFragment } from \"@starci/grammar/core\"\n"
  assert.doesNotThrow(() => tester.run("fragment-css-import", rule("fragment-css-import"), {
    valid: [
      { filename: BLOCK, code: GRAMMAR + "import \"./site-hero.fragment.css\"\nexport const A = () => <Fragment reason=\"hero art\"><div className=\"site-hero\" /></Fragment>" },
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

test("fragment-css-import: which specifiers are Fragment stylesheets", () => {
  for (const name of ["./site-hero.fragment.css", "../a/b.fragment.css", "./site.fragment.css?inline", "@/components/site/site-hero.fragment.css"]) assert.equal(isFragmentStylesheet(name), true, name)
  for (const name of ["./globals.css", "./site.css", "./card.module.css", "./fragment.css", "./x.fragment.css.map", 3]) assert.equal(isFragmentStylesheet(name), false, String(name))
})

test("a class-name constant of the same file that only a Fragment reads counts as inside; one read outside, or exported, stays judged", () => {
  const PAINT = "const PAINT = \"text-muted max-w-[67.5rem]\"\n"
  assert.doesNotThrow(() => tester.run("no-arbitrary-value", rule("no-arbitrary-value"), {
    valid: [
      { filename: BLOCK, code: GRAMMAR + PAINT + "export const A = () => <Fragment reason=\"art\"><div className={PAINT} /></Fragment>" },
      { filename: BLOCK, code: GRAMMAR + "const BOX = { wide: \"w-[42rem]\" } as const\nexport const A = () => <Fragment reason=\"art\"><div className={BOX.wide} /></Fragment>" },
    ],
    invalid: [
      { filename: BLOCK, code: GRAMMAR + PAINT + "export const A = () => <><div className={PAINT} /><Fragment reason=\"art\"><div className={PAINT} /></Fragment></>", errors: [{ messageId: "length" }] },
      { filename: BLOCK, code: GRAMMAR + "export " + PAINT + "export const A = () => <Fragment reason=\"art\"><div className={PAINT} /></Fragment>", errors: [{ messageId: "length" }] },
    ],
  }))
})
