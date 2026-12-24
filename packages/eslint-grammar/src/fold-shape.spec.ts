/**
 * Twin tests for FOLD-SHAPE (contexts/ui/structure/fold/part-place.yaml, finding code FE_FOLD_SHAPE): a fold states its answer, stops at two levels, hides nothing that is wrong and names the thing.
 *
 *   node --test src/fold-shape.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, slotTester } from "../../eslint-canon-fe/fixtures/typed/tester.ts"
import { foldShape, recommended, rules } from "./fold-shape.ts"

const BLOCK = at("apps/web/src/components/blocks/Lead/component.tsx")
const SCRIPT = at("scripts/render.tsx")
const IMPORTS = "import * as G from \"@starci/grammar/core\"\nimport { Accordion, Disclosure, Dialog, Drawer, AlertDialog, Alert, Button, Form, Input, Stack, Text, Section, CopyField } from \"@starci/grammar/core\"\n"
const code = (body: string, before = ""): string => `${IMPORTS}${before}\nexport const A = (props) => ${body}`
const ok = (body: string, before = "") => ({ filename: BLOCK, code: code(body, before) })
const bad = (body: string, errors: string | string[], before = "") => ({ filename: BLOCK, code: code(body, before), errors: [errors].flat().map((messageId) => ({ messageId })) })

const item = (fields: string): string => `{ id: "a", title: "Lịch sử", ${fields} }`
const acc = (fields: string): string => `<Accordion label="L" items={[${item(fields)}]} />`
const fold = (content: string): string => acc(`summary: "5 mốc", content: ${content}`)
const titled = (title: string): string => `<Accordion label="L" items={[{ id: "a", title: ${title}, summary: "1", content: <Text /> }]} />`
const WARN = "<Alert tone=\"cautionary\" title=\"Chờ báo giá\" />"
const DANGER = "<Alert tone=\"negative\" title=\"Lỗi\" />"

test("the law publishes one rule and it is an error", () => {
  assert.deepEqual(Object.keys(rules), ["fold-shape"])
  assert.deepEqual(recommended, { "starci-grammar/fold-shape": "error" })
})

test("FOLD-SHAPE summary: a closed row says its answer", () => {
  slotTester().run("fold-shape", foldShape, {
    valid: [
      ok(acc("summary: \"5 mốc\", content: <Text />")),
      ok(acc("summary: count, content: <Text />")),
      ok(acc("summary: <Text>2</Text>, content: <Text />")),
      ok(acc("summary: props.failed ? \"lỗi\" : undefined, content: <Text />")),
      ok(acc("summary: 0, content: <Text />")),
      // a FAQ says so on the accordion; a title the source does not spell is taken as it comes
      ok("<Accordion kind=\"faq\" label=\"FAQ\" items={[{ id: \"a\", title: \"Giá bao nhiêu?\", content: <Text /> }]} />"),
      ok("<Accordion kind={KIND} label=\"FAQ\" items={[{ id: \"a\", title: Q, content: <Text /> }]} />", "const KIND = \"faq\"\nconst Q = \"Why? \""),
      ok("<Accordion kind=\"faq\" label=\"FAQ\" items={props.items.map((item) => ({ id: item.q, title: item.q, content: <Text /> }))} />"),
      // a kind the source does not spell
      ok("<Accordion kind={props.kind} label=\"L\" items={[{ id: \"a\", title: \"T\", content: <Text /> }]} />"),
      ok("<Accordion {...props} label=\"L\" items={[{ id: \"a\", title: \"T\", content: <Text /> }]} />"),
      // what cannot be read
      ok("<Accordion label=\"L\" items={props.items} />"),
      ok("<Accordion label=\"L\" items={items} />", "import { items } from \"./data\""),
      ok("<Accordion label=\"L\" items={rows.map((row) => toItem(row))} />", "import { toItem } from \"./data\""),
      ok("<Accordion label=\"L\" items={rows.map((row) => ({ ...row, content: <Text /> }))} />"),
      ok("<Accordion label=\"L\" items={[{ id: \"a\", title: \"T\", content: <Text />, ...props.extra }]} />"),
      // not the Grammar's Accordion, or not product source
      { filename: BLOCK, code: "import { Accordion } from \"./mine\"\nexport const A = () => <Accordion items={[{ id: \"a\", title: \"T\" }]} />" },
      { filename: SCRIPT, code: code(acc("content: <Text />")) },
    ],
    invalid: [
      bad(acc("content: <Text />"), "summary"),
      bad(acc("summary: null, content: <Text />"), "summary"),
      bad(acc("summary: undefined, content: <Text />"), "summary"),
      bad(acc("summary: false, content: <Text />"), "summary"),
      bad(acc("summary: \"\", content: <Text />"), "summary"),
      bad(acc("summary: NONE, content: <Text />"), "summary", "const NONE = \"\""),
      bad(acc("...props.extra, summary: \"\", content: <Text />"), "summary"),
      // a question mark alone makes no FAQ
      bad("<Accordion label=\"L\" items={[{ id: \"a\", title: \"Giá bao nhiêu?\", content: <Text /> }]} />", "summary"),
      bad("<Accordion {...(props.open ? { defaultExpandedIds: [\"a\"] } : {})} label=\"L\" items={[{ id: \"a\", title: \"T\", content: <Text /> }]} />", "summary"),
      // the kind is no way around the rule
      bad("<Accordion kind=\"faq\" label=\"FAQ\" items={[{ id: \"a\", title: \"Giá bao nhiêu?\", content: <Text /> }, { id: \"b\", title: \"Lịch sử\", content: <Text /> }]} />", "faq"),
      bad("<G.Accordion label=\"L\" items={ITEMS} />", ["summary"], "const ITEMS = [{ id: \"a\", title: \"T\", content: null }]"),
      bad("<Accordion label=\"L\" items={rows.map((row) => ({ id: row.id, title: row.name, content: <Text /> }))} />", "summary"),
      bad("<Accordion label=\"L\" items={rows.map(toItem)} />", "summary", "const toItem = (row) => ({ id: row.id, title: row.name, content: null })"),
      bad("<Accordion label=\"L\" items={[...BASE, ...(props.owner ? [{ id: \"o\", title: \"Chủ\", content: null }] : [])]} />", ["summary", "summary"], "const BASE = [{ id: \"a\", title: \"T\", content: null }]"),
      bad("<Accordion label=\"L\" items={useMemo(() => [{ id: \"a\", title: \"T\", content: null }].filter(Boolean), [])} />", "summary"),
    ],
  })
})

test("FOLD-SHAPE level: two levels, never three", () => {
  const inner = acc("summary: \"1\", content: <Text />")
  const more = "<Disclosure title=\"Nâng cao\" body={<Text />} />"
  slotTester().run("fold-shape", foldShape, {
    valid: [
      ok(fold(more)),
      ok(`<Dialog title="T">${more}</Dialog>`),
      ok(`<Drawer title="T">${more}</Drawer>`),
      // a detail drawer stands for a page
      ok(`<Drawer title="T">${inner}</Drawer>`),
      // a confirmation is no level
      ok(fold("<AlertDialog title=\"Xóa?\" confirmLabel=\"Xóa\" cancelLabel=\"Giữ\" onConfirm={remove} />")),
      ok("<Dialog title=\"T\"><AlertDialog title=\"Xóa?\" confirmLabel=\"Xóa\" cancelLabel=\"Giữ\" onConfirm={remove} /></Dialog>"),
      // the trigger stands where the dialog is opened from, not inside it
      ok(`<Dialog title="T" trigger={<Button>Mở</Button>}><Text /></Dialog>`),
      // siblings are not nested
      ok(`<Stack>${more}${inner}<Dialog title="T"><Text /></Dialog></Stack>`),
      // a second Disclosure the source does not surely draw, or one behind a component, is left
      ok(fold(`<Stack>${more}{props.on && ${more}}</Stack>`)),
      ok(`<Drawer title="T">{props.a ? ${more} : ${more}}</Drawer>`),
      ok(`<Drawer title="T">${more}<More /></Drawer>`, `const More = () => ${more}`),
      // one in each item, and two on an open page
      ok(`<Accordion label="L" items={[{ id: "a", title: "A", summary: "1", content: ${more} }, { id: "b", title: "B", summary: "2", content: ${more} }]} />`),
      ok(`<Stack>${more}${more}</Stack>`),
      // an imported component is not read
      ok("<Dialog title=\"T\"><History /></Dialog>", "import { History } from \"./history\""),
      // two steps away is not followed
      ok("<Dialog title=\"T\"><Outer /></Dialog>", `const Deep = () => ${inner}\nconst Outer = () => <Deep />`),
    ],
    invalid: [
      bad(fold(inner), "level"),
      bad(fold(`<Stack><Text />{props.on && ${inner}}</Stack>`), "level"),
      bad(fold("<History />"), "level", `const History = () => ${inner}`),
      bad(fold("body"), "level", `const body = ${inner}`),
      bad(`<Dialog title="T">${inner}</Dialog>`, "level"),
      bad("<Dialog title=\"T\"><Dialog title=\"U\"><Text /></Dialog></Dialog>", "level"),
      bad("<Dialog title=\"T\" footer={(close) => <Drawer title=\"U\" />}><Text /></Dialog>", "level"),
      bad(`<Dialog title="T"><Stack>{rows.map((row) => <Drawer key={row} title="U">${more}</Drawer>)}</Stack></Dialog>`, "level"),
      bad("<Dialog title=\"T\"><Detail /></Dialog>", "level", `function Detail() { return ${inner} }`),
      bad(`<Disclosure title="Nâng cao" body={<Stack>${more}</Stack>} />`, "level"),
      // a single one
      bad(fold(`<Stack>${more}${more}</Stack>`), "level"),
      bad(`<Dialog title="T">${more}<Stack>${more}</Stack></Dialog>`, "level"),
      bad(`<Drawer title="T"><>${more}${more}${more}</></Drawer>`, ["level", "level"]),
    ],
  })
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

test("FOLD-SHAPE trigger: it names the thing", () => {
  slotTester().run("fold-shape", foldShape, {
    valid: [
      ok(titled("\"Lịch sử\"")),
      ok(titled("\"Chi tiết kỹ thuật\"")),
      ok(titled("\"More runs\"")),
      ok(titled("t(\"details\")")),
      ok("<Disclosure title=\"Thông tin khác\" body={<Text />} />"),
      ok("<Disclosure title={props.title} body={<Text />} />"),
      ok("<Dialog title=\"Chi tiết\"><Text /></Dialog>"),
    ],
    invalid: [
      ...["Xem thêm", "Chi tiết", "Khác", "Thêm", "More", "Details", "Other", "See more", "Show more", " CHI TIẾT "].map((words) => bad(titled(JSON.stringify(words)), "trigger")),
      bad("<Disclosure title=\"Details\" body={<Text />} />", "trigger"),
      bad("<Disclosure title={LABEL} body={<Text />} />", "trigger", "const LABEL = \"Xem thêm\""),
    ],
  })
})

test("FOLD-SHAPE before and after: the lead page and the settings accordion", () => {
  const lead = (top: string, content: string): string =>
    `<Stack>${top}<Accordion label="Hồ sơ" items={[{ id: "quote", title: "Báo giá", summary: "1 chờ duyệt", content: <Stack>${content}<Text>12.000.000đ</Text></Stack> }]} /></Stack>`
  const settings = (first: string, second: string): string =>
    `<Accordion label="Cài đặt" items={[{ id: "owner", title: "Người phụ trách", ${first}content: <Text /> }, { id: "limit", title: "Hạn mức", ${second}content: <Text /> }]} />`
  slotTester().run("fold-shape", foldShape, {
    valid: [
      ok(lead(WARN, "")),
      ok(settings("summary: \"Lan\", ", "summary: \"20 lượt mỗi ngày\", ")),
    ],
    invalid: [
      bad(lead("", WARN), "hidden"),
      bad(settings("", ""), ["summary", "summary"]),
    ],
  })
})
