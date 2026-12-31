/** What `findRawBrandValue` takes for a raw brand value; the patterns are `@starci/eslint-grammar`'s. */
import assert from "node:assert/strict"
import test from "node:test"
import { findRawBrandValue } from "./lib/brand-value.ts"

test("findRawBrandValue classifies the same samples the TypeScript rule reports or leaves alone", () => {
  assert.deepEqual(findRawBrandValue("#ff0000"), { kind: "color", value: "#ff0000" })
  assert.deepEqual(findRawBrandValue("#abc"), { kind: "color", value: "#abc" })
  assert.deepEqual(findRawBrandValue("rgb(0 0 0)"), { kind: "color", value: "rgb(...)" })
  assert.deepEqual(findRawBrandValue("color-mix(in oklab, red, blue)"), { kind: "color", value: "color-mix(...)" })
  assert.deepEqual(findRawBrandValue("12px"), { kind: "length", value: "12px" })
  assert.deepEqual(findRawBrandValue("0 -1.5px"), { kind: "length", value: "-1.5px" })
  assert.equal(findRawBrandValue("#ffffff80")?.kind, "color")
  assert.equal(findRawBrandValue("#top"), null)
  assert.equal(findRawBrandValue("var(--accent)"), null)
  assert.equal(findRawBrandValue("12rem"), null)
  assert.equal(findRawBrandValue("w-[12px]"), null)
  assert.equal(findRawBrandValue("url(#add)"), null)
  assert.equal(findRawBrandValue(undefined), null)
  assert.deepEqual(findRawBrandValue("1rem solid red", "border"), { kind: "color", value: "red" })
  assert.deepEqual(findRawBrandValue("navy", "--accent"), { kind: "color", value: "navy" })
  assert.equal(findRawBrandValue("red", "animation-name"), null)
  assert.equal(findRawBrandValue("Gold Sans", "--font"), null)
  assert.equal(findRawBrandValue("transparent", "background"), null)
  assert.equal(findRawBrandValue("var(--accent-red)", "color"), null)
})
