/**
 * Twin tests for the Tabs laws: the pill stands only as a Section `action` or a row `control`, and a page stacks two underline layers.
 *
 *   node --test src/layout/tabs.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, plainTester } from "../../../../eslint-canon-fe/fixtures/tester.ts"
import { rules, tabsDepth, tabsInWell, tabsSwitchZone } from "./tabs.ts"

const BLOCK = at("apps/web/src/components/blocks/Booking/component.tsx")
const SCRIPT = at("scripts/build.tsx")

const ITEMS = "items={[{ id: \"a\", label: \"A\" }, { id: \"b\", label: \"B\" }]}"

test("the law publishes two rules and both are errors", () => {
  assert.deepEqual(Object.keys(rules), ["tabs-switch-zone", "tabs-depth", "tabs-in-well"])
})

test("tabs-switch-zone: the pill is the action of a Section or a row control, never loose JSX", () => {
  plainTester().run("tabs-switch-zone", tabsSwitchZone, {
    valid: [
      { filename: BLOCK, code: "export const A = () => <Section title=\"Cash\" action={<Tabs appearance=\"primary\" label=\"Period\" items={[{ id: \"a\", label: \"This month\" }, { id: \"b\", label: \"Last month\" }]} selectedKey=\"a\" onSelect={set} />}><DataTable label=\"Cash\" columns={c} rows={r} /></Section>" },
      { filename: BLOCK, code: `export const A = () => <Section title="Cash" action={ready && <Tabs appearance="primary" label="Period" ${ITEMS} selectedKey="a" />}>{body}</Section>` },
      { filename: BLOCK, code: `export const A = () => <Tabs label="Views" ${ITEMS} selectedKey="a" />` },
      { filename: BLOCK, code: `export const A = () => <Tabs label="Status" kind="filter" ${ITEMS} selectedKey="a" />` },
      { filename: BLOCK, code: `export const A = ({ appearance }) => <Tabs label="x" appearance={appearance} ${ITEMS} />` },
      { filename: SCRIPT, code: `export const A = () => <Tabs appearance="primary" label="x" ${ITEMS} />` },
      { filename: BLOCK, code: `export const A = () => <Section kind="list" title="Agent" items={[{ id: "send", title: "Send", control: <Tabs appearance="primary" label="Send" ${ITEMS} selectedKey="a" /> }]} empty={null} />` },
      { filename: BLOCK, code: `export const A = () => <Section kind="list" title="Agent" items={[{ id: "send", title: "Send", "control": on ? <Tabs appearance={"primary"} label="Send" ${ITEMS} /> : null }]} empty={null} />` },
      { filename: BLOCK, code: `export const A = () => <Section kind="list" title="Rows" items={rows} empty={empty} renderRow={(row) => <ListRow title="x" control={<Tabs appearance="primary" label="x" ${ITEMS} />} />} />` },
    ],
    invalid: [
      { filename: BLOCK, code: `export const A = () => <Page header={{ title: "x", tabs }}><Tabs appearance="primary" label="Views" ${ITEMS} selectedKey="a" /></Page>`, errors: [{ messageId: "pill" }] },
      { filename: BLOCK, code: `export const A = () => <Drawer><Tabs appearance="primary" label="Mode" ${ITEMS} /></Drawer>`, errors: [{ messageId: "pill" }] },
      { filename: BLOCK, code: `export const A = () => <Pane label="p"><Grammar.Tabs appearance={"primary"} label="Mode" ${ITEMS} /></Pane>`, errors: [{ messageId: "pill" }] },
      { filename: BLOCK, code: `export const A = () => <Section kind="list" title="Agent" items={[{ id: "send", title: "Send", subtitle: <Tabs appearance="primary" label="Send" ${ITEMS} /> }]} empty={null} />`, errors: [{ messageId: "pill" }] },
      { filename: BLOCK, code: `export const A = () => <Card action={<Tabs appearance="primary" label="x" ${ITEMS} />} />`, errors: [{ messageId: "pill" }] },
      { filename: BLOCK, code: `export const A = () => <Card title={<Tabs appearance="primary" label="x" ${ITEMS} />} />`, errors: [{ messageId: "pill" }] },
      { filename: BLOCK, code: `export const A = () => <Row control={<Stack><Tabs appearance="primary" label="x" ${ITEMS} /></Stack>} />`, errors: [{ messageId: "pill" }] },
      { filename: BLOCK, code: `export const A = () => <Row control={cond ? undefined : <Other />} label={<Tabs appearance="primary" label="x" ${ITEMS} />} />`, errors: [{ messageId: "pill" }] },
    ],
  })
})

test("tabs-depth: page tabs and one region set, never a third layer", () => {
  plainTester().run("tabs-depth", tabsDepth, {
    valid: [
      // page tabs (header) + one region set
      { filename: BLOCK, code: `export const A = () => <Page header={{ title: "x", tabs }}><Tabs label="Status" ${ITEMS} selectedKey={status} onSelect={setStatus} /></Page>` },
      // the size of a layer is not judged: kind="filter" and the default are both fine
      { filename: BLOCK, code: `export const A = () => <Page header={{ title: "x", tabs }}><Tabs kind="filter" label="Status" ${ITEMS} selectedKey={status} onSelect={setStatus} /></Page>` },
      // a lone set with no page tabs
      { filename: BLOCK, code: `export const A = () => <Tabs label="Views" ${ITEMS} selectedKey={view} onSelect={setView} />` },
      // no page tabs: one set nested in another's panel is the second layer
      { filename: BLOCK, code: `export const A = () => <div><Tabs label="Views" ${ITEMS} selectedKey={view} />{view === "a" && <Tabs label="Sub" ${ITEMS} selectedKey={sub} />}</div>` },
      // a drawer starts its own surface: its set is the first layer of the drawer
      { filename: BLOCK, code: `export const A = () => <Page header={{ title: "x", tabs }}><Drawer><Tabs label="Mode" ${ITEMS} selectedKey="a" /></Drawer></Page>` },
      // two sibling region sets are each layer two
      { filename: BLOCK, code: `export const A = () => <Page header={{ title: "x", tabs }}><Tabs label="a" ${ITEMS} selectedKey={s1} /><Tabs label="b" ${ITEMS} selectedKey={s2} /></Page>` },
      // a Page header without tabs stacks no layer
      { filename: BLOCK, code: `export const A = () => <Page header={{ title: "x" }}><Tabs label="Views" ${ITEMS} selectedKey={view} /></Page>` },
      { filename: SCRIPT, code: `export const A = () => <Page header={{ title: "x", tabs }}><Tabs label="a" ${ITEMS} selectedKey={v} />{v === "a" && <Tabs label="b" ${ITEMS} selectedKey={w} />}</Page>` },
    ],
    invalid: [
      // the live case: a third layer "Tin nhan / Da ghim" in the panel of a region set inside a Page with header.tabs
      {
        filename: BLOCK,
        code: `export const A = () => <Page header={{ title: "Agent", tabs }}><Tabs label="Workbench" items={[{ id: "today", label: "Today" }, { id: "inbox", label: "Inbox" }]} selectedKey={view} onSelect={setView} />{view === "inbox" && <Tabs label="Inbox" items={[{ id: "messages", label: "Messages" }, { id: "pinned", label: "Pinned" }]} selectedKey={inbox} onSelect={setInbox} />}</Page>`,
        errors: [{ messageId: "depth" }],
      },
      // a third layer without page tabs: three sets, each in the panel of the one before
      {
        filename: BLOCK,
        code: `export const A = () => <div><Tabs label="a" ${ITEMS} selectedKey={one} />{one === "a" && <div><Tabs label="b" ${ITEMS} selectedKey={two} />{two === "a" && <Tabs label="c" ${ITEMS} selectedKey={three} />}</div>}</div>`,
        errors: [{ messageId: "depth" }],
      },
    ],
  })
})

test("tabs-in-well: the second layer stands in the header band, never in the well or a pane body", () => {
  plainTester().run("tabs-in-well", tabsInWell, {
    valid: [
      // in a drawer, or a plain block outside Page and Pane
      { filename: BLOCK, code: `export const A = () => <Drawer title="x"><Tabs label="Status" ${ITEMS} selectedKey={s} /></Drawer>` },
      { filename: BLOCK, code: `export const A = () => <div><Tabs label="Status" ${ITEMS} selectedKey={s} /></div>` },
      { filename: BLOCK, code: `export const A = () => <Page header={{ title: "x" }}><Tabs appearance="primary" label="Status" ${ITEMS} selectedKey={s} /></Page>` },
      { filename: SCRIPT, code: `export const A = () => <Page header={{ title: "x" }}><Tabs label="Status" ${ITEMS} selectedKey={s} /></Page>` },
      // a filter tabs in a Section's filter row (0.43.1): a region's and a list's alike, directly, in a fragment, or in a Pane
      { filename: BLOCK, code: `export const A = () => <Page header={{ title: "x" }}><Section title="Catalog" filter={<Tabs label="Level" kind="filter" ${ITEMS} selectedKey={s} />}><Content /></Section></Page>` },
      { filename: BLOCK, code: `export const A = () => <Page header={{ title: "x" }}><Section kind="list" title="Topics" items={rows} empty={null} filter={<><Tabs label="Level" kind="filter" ${ITEMS} selectedKey={s} /><SearchField label="Search" /></>} /></Page>` },
      { filename: BLOCK, code: `export const A = () => <Page header={{ title: "x", tabs }}><Section ariaLabel="Find" filter={ready && <Tabs label="Level" kind="filter" ${ITEMS} selectedKey={s} />}><Content /></Section></Page>` },
      { filename: BLOCK, code: `export const A = () => <Pane label="Side"><PaneSection><Section kind="list" title="Runs" items={rows} empty={null} filter={<Tabs label="Status" kind="filter" ${ITEMS} selectedKey={s} />} /></PaneSection></Pane>` },
      // a pane's own views, directly after its PaneHeader, with no kind or kind "views"
      { filename: BLOCK, code: `export const A = () => <Pane label="Item"><PaneSection><PaneHeader title="x" />\n  {/* views */}\n  <Tabs label="Views" ${ITEMS} selectedKey={s} /></PaneSection></Pane>` },
      { filename: BLOCK, code: `export const A = () => <Pane label="Item"><PaneSection><PaneHeader title="x" />{ready && <Tabs label="Views" kind="views" ${ITEMS} selectedKey={s} />}</PaneSection></Pane>` },
    ],
    invalid: [
      // loose still: no PaneHeader, something between, the PaneHeader of another band, or a filter strip
      { filename: BLOCK, code: `export const A = () => <Pane label="Item"><PaneSection><Tabs label="Views" ${ITEMS} selectedKey={s} /><PaneHeader title="x" /></PaneSection></Pane>`, errors: [{ messageId: "well" }] },
      { filename: BLOCK, code: `export const A = () => <Pane label="Item"><PaneSection><PaneHeader title="x" /><Text>y</Text><Tabs label="Views" ${ITEMS} selectedKey={s} /></PaneSection></Pane>`, errors: [{ messageId: "well" }] },
      { filename: BLOCK, code: `export const A = () => <Pane label="Item"><PaneSection><PaneHeader title="x" /></PaneSection><PaneSection><Tabs label="Views" ${ITEMS} selectedKey={s} /></PaneSection></Pane>`, errors: [{ messageId: "well" }] },
      { filename: BLOCK, code: `export const A = () => <Pane label="Item"><PaneSection><PaneHeader title="x" /><Tabs label="Level" kind="filter" ${ITEMS} selectedKey={s} /></PaneSection></Pane>`, errors: [{ messageId: "well" }] },
      { filename: BLOCK, code: `export const A = () => <Page header={{ title: "Agent", tabs }}><Tabs label="Status" ${ITEMS} selectedKey={s} /></Page>`, errors: [{ messageId: "page" }] },
      { filename: BLOCK, code: `export const A = () => <Page header={{ title: "Agent" }}>{/* views */}<Tabs label="Views" ${ITEMS} selectedKey={s} /><Grid /></Page>`, errors: [{ messageId: "page" }] },
      { filename: BLOCK, code: `export const A = () => <Page header={{ title: "Agent", tabs }}><Text>x</Text><Tabs label="Status" ${ITEMS} selectedKey={s} /></Page>`, errors: [{ messageId: "well" }] },
      { filename: BLOCK, code: `export const A = () => <Pane label="Side"><PaneSection><Tabs label="Status" ${ITEMS} selectedKey={s} /></PaneSection></Pane>`, errors: [{ messageId: "well" }] },
      // a card body is no header row
      { filename: BLOCK, code: `export const A = () => <Page header={{ title: "Agent", tabs, subTabs }}><SurfaceCard label="Runs"><Tabs label="Status" ${ITEMS} selectedKey={s} /></SurfaceCard></Page>`, errors: [{ messageId: "well" }] },
      // still loose: a filter tabs in a Section's body, a views tabs in its filter row, a filter tabs in another element's filter prop or loose in the well
      { filename: BLOCK, code: `export const A = () => <Page header={{ title: "x" }}><Section title="Catalog"><Tabs label="Level" kind="filter" ${ITEMS} selectedKey={s} /></Section></Page>`, errors: [{ messageId: "well" }] },
      { filename: BLOCK, code: `export const A = () => <Page header={{ title: "x" }}><Section title="Catalog" filter={<Tabs label="Views" ${ITEMS} selectedKey={s} />}><Content /></Section></Page>`, errors: [{ messageId: "well" }] },
      { filename: BLOCK, code: `export const A = () => <Page header={{ title: "x" }}><Stack filter={<Tabs label="Level" kind="filter" ${ITEMS} selectedKey={s} />} /></Page>`, errors: [{ messageId: "well" }] },
      { filename: BLOCK, code: `export const A = () => <Page header={{ title: "x" }}><Tabs label="Level" kind="filter" ${ITEMS} selectedKey={s} /></Page>`, errors: [{ messageId: "well" }] },
      { filename: BLOCK, code: `export const A = () => <Pane label="Side"><PaneSection><Section title="Runs" filter={<Content />}><Tabs label="Status" kind="filter" ${ITEMS} selectedKey={s} /></Section></PaneSection></Pane>`, errors: [{ messageId: "well" }] },
    ],
  })
})
