/** A look comes from the Grammar. The cases that earn their place are the near misses: a fragment link that reads like a hex, a tone word, a `data:` URI. */
import test from "node:test"
import { at, plainTester } from "../../../../eslint-canon-fe/fixtures/tester.ts"
import { rules } from "./brand-values.ts"

const BLOCK = at("apps/web/src/components/blocks/Feed/index.tsx")
const GRAMMAR = 'import { Fragment } from "@starci/grammar/core"\n'
const rule = rules["no-raw-brand-value"]!
const valid = (code: string) => ({ filename: BLOCK, code })
const refused = (code: string, ...ids: readonly string[]) => ({ filename: BLOCK, code, errors: ids.map((messageId) => ({ messageId })) })

test("no-raw-brand-value: a colour, a palette class and a pixel length", () => {
  plainTester().run("no-raw-brand-value", rule, {
    valid: [
      valid('const E = () => <div className="bg-surface text-foreground p-4" />'),
      valid('const E = () => <a href="#fee">skip</a>'),
      valid('const E = () => <label htmlFor="#abc" id="#def" />'),
      valid('const E = () => <Chip color="primary" tone="red" />'),
      valid('const E = () => <svg><path fill="currentColor" stroke="none" /></svg>'),
      valid('const u = "data:image/svg+xml,%3Csvg width=\'12px\' fill=\'#fff\'/%3E"'),
      valid('const u = "https://example.test/a#fff"'),
      valid('import a from "./a#fff"\nexport { b } from "./b#fff"'),
      valid('const s = "step2px"'),
      // the brackets of a size class belong to no-arbitrary-value
      valid('const c = "w-[12px]"'),
      valid('const c = "bg-[var(--accent)] text-[length:var(--x)] bg-redwood"'),
    ],
    invalid: [
      { filename: at("packages/app-ui/src/leaves/Badge/index.tsx"), code: 'const c = "#ff0000"', errors: [{ messageId: "color" }] },
      { filename: at("apps/web/src/components/blocks/Feed/fixtures/copy.ts"), code: 'const c = "#ff0000"', errors: [{ messageId: "color" }] },
      ...['"#f00"', '"#ff000080"', '"rgba(0, 0, 0, 0.5)"', '"oklch(0.7 0.1 200)"', '"bg-[#fff]"', '"bg-[red] p-4"', '"text-[color:navy]"', '"hover:bg-red-500"', "`border-slate-200 p-4`", "`1px solid #ccc`"]
        .map((text) => refused(`const c = ${text}`, "color")),
      refused('const w = "12px"', "length"),
      refused('const w = "margin 0 -4.5px"', "length"),
      refused('const E = () => <svg><path fill="red" /></svg>', "color"),
      refused('const E = () => <svg><path fill={"#123456"} /></svg>', "color"),
    ],
  })
})

test("no-raw-brand-value: a style, on an element or on a DOM node", () => {
  plainTester().run("no-raw-brand-value", rule, {
    valid: [
      valid("element.dataset.state = value"),
      valid('element.setAttribute("data-state", value)'),
      valid("const look = Object.assign({}, style)"),
      valid('map.setProperty("name", value)'),
      valid("const E = (p) => <Chart {...p} />"),
    ],
    invalid: [
      refused("const E = () => <div style={{ width: 0 }} />", "style"),
      refused("const E = () => <Card style={look} />", "style"),
      refused('const E = () => <div style="compact" />', "style"),
      refused('const E = () => <Card style={isShort ? "compact" : look} />', "style"),
      refused('const E = () => <Card style="#123456" />', "color"),
      refused("const E = () => <Card {...{ style: look }} />", "style"),
      refused("element.style.width = value", "domStyle"),
      refused("ref.current!.style.width = value", "domStyle"),
      refused('element.style.setProperty("--x", value)', "domStyle"),
      refused('element.style.removeProperty("--x")', "domStyle"),
      refused('element.setAttribute("style", value)', "domStyle"),
      refused("Object.assign(element.style, look)", "domStyle"),
    ],
  })
})

test("no-raw-brand-value: a Fragment region keeps its own classes and lengths, and no style and no hex", () => {
  const region = (inside: string) => `${GRAMMAR}export const A = () => <Fragment reason="own: seat map">${inside}</Fragment>`
  plainTester().run("no-raw-brand-value", rule, {
    valid: [valid(region('<i className="bg-red-500" title="12px" />')), valid(region('<svg><path stroke="red" /></svg>')),
      // a place the browser measured goes to the fragment's sheet as custom properties
      valid(region('<i style={{ "--left": left, "--top": top } as CSSProperties} />')),
      valid('const E = () => <RelativeTime dateTime={at} style="compact" />'),
      valid('const E = () => <G.RelativeTime dateTime={at} style={isShort ? "compact" : "long"} />'),
      valid(`${GRAMMAR}export const A = ({ left }) => { const place = { "--left": left }; return <Fragment reason="own: seat map"><i style={place} /></Fragment> }`),
    ],
    invalid: [
      refused(region("<i style={{ width: 0 }} />"), "style"),
      refused(region('<i style={{ "--left": left, width: 0 }} />'), "style"),
      refused(region('<i style={{ "--left": left, ...rest }} />'), "style"),
      refused(region("<i style={{}} />"), "style"),
      refused(region("<i style={props.place} />"), "style"),
      refused(region('<i style={{ "--ink": "#123456" }} />'), "color"),
      refused('const E = () => <i style={{ "--left": left }} />', "style"),
      refused(region('<svg><path stroke="#123456" /></svg>'), "color"),
      refused(`${GRAMMAR}export const A = () => <><i title="12px" /><Fragment reason="own: seat map"><i title="12px" /></Fragment></>`, "length"),
    ],
  })
})
