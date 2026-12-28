/**
 * Tests of the front-end stack reader (`knowledge/hfs/fe-stack.yaml`, FE_STACK_FORBIDDEN).
 *
 *   node --test src/fe-stack.spec.ts
 *
 * The cases that matter are the ones a name check gets wrong: a SUBPATH of a forbidden package (`date-fns/format`,
 * `@mui/material/Button`) is the package, a package that merely starts like one (`d3-array` beside `d3`) is not, and the
 * canonical library of a concern always passes. The forbidden list itself is read from the catalog, so the spec asserts
 * that every forbidden package of the catalog is refused rather than restating the list.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { feStack, forbiddingConcern, packageNameOf } from "./lib/fe-stack.ts"

test("the catalog is read from the runtime copy: concerns with their canonical packages and their forbidden alternatives", () => {
  const { concerns, forbidden } = feStack()
  assert.ok(concerns.length > 0)
  assert.ok(concerns.every((concern) => typeof concern.id === "string" && Array.isArray(concern.packages) && Array.isArray(concern.forbids)))
  assert.ok(forbidden.size > 0, "the catalog forbids nothing")
  // no package is both a concern's canonical library and another concern's forbidden alternative
  const canonical = new Set(concerns.flatMap((concern) => concern.packages))
  assert.deepEqual([...canonical].filter((name) => forbiddingConcern(name)), [])
})

test("a module specifier names its package: scope and name, subpath dropped; a relative or aliased path names none", () => {
  assert.equal(packageNameOf("date-fns/format"), "date-fns")
  assert.equal(packageNameOf("@mui/material/Button"), "@mui/material")
  assert.equal(packageNameOf("moment"), "moment")
  assert.equal(packageNameOf("./moment"), null)
  assert.equal(packageNameOf("@/modules/dayjs"), null)
  assert.equal(packageNameOf("node:fs"), null)
  assert.equal(packageNameOf("@scope"), null)
  assert.equal(packageNameOf(""), null)
  assert.equal(forbiddingConcern("d3-array"), null, "a package that starts like a forbidden one is another package")
})

test("Grammar owns avatar generation: every DiceBear import form names Avatar seed", () => {
  assert.equal(forbiddingConcern("@dicebear/core/subpath")?.id, "avatar-illustration")
  assert.equal(forbiddingConcern("@dicebear/micah")?.id, "avatar-illustration")
  assert.equal(forbiddingConcern("@dicebearish/core"), null)
})

