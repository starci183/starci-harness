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

test("fe-stack-import: a forbidden library used only inside Fragment is not judged; used outside it is", () => {
  assert.doesNotThrow(() => tester.run("fe-stack-import", rule("fe-stack-import"), {
    valid: [{ filename: BLOCK, code: GRAMMAR + "import { useSpring } from \"@react-spring/web\"\nexport const A = () => <Fragment reason=\"spring\"><div style={useSpring({ opacity: 1 })} /></Fragment>" }],
    invalid: [{ filename: BLOCK, code: "import gsap from \"gsap\"\nexport const A = () => { gsap.to(\"a\", {}); return null }", errors: [{ messageId: "forbidden" }] }],
  }))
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
