/** A size class is a whole step of the scale. */
import test from "node:test"
import { at, plainTester } from "../../../../eslint-canon-fe/fixtures/tester.ts"
import { noArbitraryValue } from "./arbitrary-value.ts"

const LEAF = at("apps/web/src/components/leaves/Text/index.tsx")
const CLASS_NAMES = at("apps/web/src/components/leaves/Text/classNames.ts")

test("no-arbitrary-value", () => {
  plainTester().run("no-arbitrary-value", noArbitraryValue, {
    valid: [
      ...['"w-40 max-w-prose top-2"', '"[&>*]:w-full"', '"w-1/2"',
        // a gap and a colour are said by the spacing rule and the brand rule
        '"gap-[13px] text-[#ff0000]"'].map((text) => ({ filename: LEAF, code: `const C = ${text}` })),
    ],
    invalid: [
      ...['"max-w-[42rem]"', '"size-[18px]"', '"h-2.5"', '"md:min-h-1.5 p-4"', '"-top-0.5"', '"inset-x-1.5"']
        .map((text) => ({ filename: LEAF, code: `const C = ${text}`, errors: [{ messageId: "length" }] })),
      { filename: CLASS_NAMES, code: 'const C = { x: { classes: ["flex", "w-[7px]"] } }', errors: [{ messageId: "length" }] },
    ],
  })
})
