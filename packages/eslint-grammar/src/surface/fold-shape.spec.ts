/**
 * Twin tests for FOLD-SHAPE (finding code FE_FOLD_SHAPE): a fold hides nothing that is wrong.
 *
 *   node --test src/surface/fold-shape.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, slotTester } from "../../../eslint-canon-fe/fixtures/typed/tester.ts"
import { foldShape, recommended, rules } from "./fold-shape.ts"

const BLOCK = at("apps/web/src/components/blocks/Lead/component.tsx")
const IMPORTS = "import * as G from \"@starci/grammar/core\"\nimport { Accordion, Disclosure, Dialog, Drawer, AlertDialog, Alert, Button, Form, Input, Stack, Text, Section, CopyField } from \"@starci/grammar/core\"\n"
const code = (body: string, before = ""): string => `${IMPORTS}${before}\nexport const A = (props) => ${body}`
const ok = (body: string, before = "") => ({ filename: BLOCK, code: code(body, before) })
const bad = (body: string, errors: string | string[], before = "") => ({ filename: BLOCK, code: code(body, before), errors: [errors].flat().map((messageId) => ({ messageId })) })

const item = (fields: string): string => `{ id: "a", title: "Lịch sử", ${fields} }`
const acc = (fields: string): string => `<Accordion label="L" items={[${item(fields)}]} />`
const fold = (content: string): string => acc(`summary: "5 mốc", content: ${content}`)
const WARN = "<Alert tone=\"cautionary\" title=\"Chờ báo giá\" />"
const DANGER = "<Alert tone=\"negative\" title=\"Lỗi\" />"

test("the law publishes one rule and it is an error", () => {
  assert.deepEqual(Object.keys(rules), ["fold-shape"])
  assert.deepEqual(recommended, { "starci-grammar/fold-shape": "error" })
})

test("FOLD-SHAPE hidden: what is wrong is never folded", () => {
  const form = (alert: string): string => `<Form>{props.error && ${alert}}<Input label="Tên" /></Form>`
  slotTester().run("fold-shape", foldShape, {
    valid: [
      ok(fold("<Alert tone=\"informative\" title=\"Ghi chú\" />")),
      ok(fold("<Alert title=\"Ghi chú\" />")),
      ok(fold("<Alert tone={props.tone} title=\"T\" />")),
      ok(fold("<Alert tone={props.failed ? \"negative\" : \"informative\"} title=\"T\" />")),
      ok(`<Stack>${DANGER}${fold("<Text />")}</Stack>`),
      ok(`<Dialog title="T">${DANGER}</Dialog>`),
      ok(`<Drawer title="T">${WARN}</Drawer>`),
      ok(fold(`<Dialog title="T">${DANGER}</Dialog>`)),
      // the answer to an action of the same folded content
      ok(fold(form(DANGER))),
      ok(`<Disclosure title="Đổi tên" body={${form(DANGER)}} />`),
      ok(fold("<Rename />"), `const Rename = () => { const s = useSave(); if (!s.failed) return <Input label="Tên" />; return <Stack><Input label="Tên" />${DANGER}</Stack> }`),
    ],
    invalid: [
      bad(fold(WARN), "hidden"),
      bad(fold(DANGER), "hidden"),
      bad(fold("<Alert tone={props.hard ? \"negative\" : \"cautionary\"} title=\"T\" />"), "hidden"),
      bad(`<Disclosure title="Cấu hình" body={${DANGER}} />`, "hidden"),
      bad(`<Drawer title="T"><Disclosure title="Cấu hình" body={${WARN}} /></Drawer>`, "hidden"),
      // guarded, but the folded content has no form
      bad(fold(`<Stack>{props.error && ${DANGER}}</Stack>`), "hidden"),
      // a form, but the alert is always drawn
      bad(fold(`<Form>${DANGER}<Input label="Tên" /></Form>`), "hidden"),
      // a read-only copy field is no form
      bad(fold(`<Stack>{props.error && ${DANGER}}<CopyField label="Khóa" value="x" /></Stack>`), "hidden"),
      bad(fold("<Quote />"), "hidden", `const Quote = () => ${WARN}`),
    ],
  })
})

test("FOLD-SHAPE before and after: the lead page", () => {
  const lead = (top: string, content: string): string =>
    `<Stack>${top}<Accordion label="Hồ sơ" items={[{ id: "quote", title: "Báo giá", summary: "1 chờ duyệt", content: <Stack>${content}<Text>12.000.000đ</Text></Stack> }]} /></Stack>`
  slotTester().run("fold-shape", foldShape, {
    valid: [ok(lead(WARN, ""))],
    invalid: [bad(lead("", WARN), "hidden")],
  })
})
