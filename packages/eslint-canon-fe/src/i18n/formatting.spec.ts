/** Values are written by next-intl's formatter. */
import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { useIntlFormatter } from "./formatting.ts"

const BLOCK = at("apps/web/src/components/blocks/Feed/component.tsx")
const SPEC = at("apps/web/src/components/blocks/Feed/component.spec.tsx")

test("use-intl-formatter", () => {
  plainTester().run("use-intl-formatter", useIntlFormatter, {
    valid: [
      { filename: BLOCK, code: "const format = useFormatter(); const text = format.dateTime(date, 'short')" },
      { filename: BLOCK, code: "const zone = Intl.DateTimeFormat().resolvedOptions().timeZone; const other = new Intl.DateTimeFormat().resolvedOptions()" },
      { filename: BLOCK, code: "const order = new Intl.Collator(locale).compare; const up = name.toLocaleUpperCase(locale)" },
      { filename: BLOCK, code: "import { Intl } from './intl'; const text = new Intl.NumberFormat(locale)" },
      { filename: SPEC, code: "const text = total.toLocaleString('vi')" },
      { filename: at("scripts/render.tsx"), code: "const text = total.toLocaleString()" },
    ],
    invalid: [
      ...["new Intl.DateTimeFormat(locale).format(date)", "Intl.NumberFormat(locale).format(1)", "new globalThis.Intl.ListFormat(locale)", "date.toLocaleDateString()", "read()?.total.toLocaleString(locale)", "date['toLocaleTimeString']()"]
        .map((code) => ({ filename: BLOCK, code: `const text = ${code}`, errors: [{ messageId: "formatter" }] })),
    ],
  })
})
