/**
 * Twin tests for the proximity law (GAP-PROXIMITY): a Grammar layout element stands at least one gap step closer than its parent.
 *
 *   node --test src/layout/gap-proximity.spec.ts
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import test from "node:test"
import * as parser from "@typescript-eslint/parser"
import { Linter } from "eslint"
import { at, fixtureHfs, plainTester } from "../../../../eslint-canon-fe/fixtures/tester.ts"
import { gapProximity, rules } from "./gap-proximity.ts"

const BLOCK = at("apps/web/src/components/blocks/Runs/component.tsx")
const SCRIPT = at("scripts/render.tsx")
const IMPORTS = "import * as G from \"@starci/grammar/core\"\nimport { Stack, Cluster, Section, PaneSection, Grid, Form, Fieldset, SurfaceCard, Drawer, Dialog, Input, Select, Field, Text } from \"@starci/grammar/core\"\n"
const wide = { messageId: "wide" }
const code = (body: string): string => `${IMPORTS}export const A = () => ${body}`

test("the law publishes one rule and it is an error", () => {
  assert.deepEqual(Object.keys(rules), ["gap-proximity"])
})

test("GAP-PROXIMITY: a child stands at least one step closer than its parent", () => {
  plainTester().run("gap-proximity", gapProximity, {
    valid: [
      // each step down
      { filename: BLOCK, code: code("<Stack gap=\"region\"><Stack gap=\"section\"><Stack gap=\"row\"><Cluster gap=\"inline\"><Cluster gap=\"identity\" /></Cluster></Stack></Stack></Stack>") },
      // a Section (row) inside a section stack
      { filename: BLOCK, code: code("<Stack gap=\"section\"><Section kind=\"list\" /></Stack>") },
      // a Section's own gap is row: an inline cluster inside it is fine
      { filename: BLOCK, code: code("<Section><Cluster gap=\"inline\" /></Section>") },
      // a PaneSection defaults to inline; an identity cluster is closer
      { filename: BLOCK, code: code("<PaneSection><Cluster gap=\"identity\" /></PaneSection>") },
      { filename: BLOCK, code: code("<PaneSection gap=\"section\"><Stack gap=\"row\" /></PaneSection>") },
      // grids by kind
      { filename: BLOCK, code: code("<Stack gap=\"section\"><Grid kind=\"form\" /></Stack>") },
      { filename: BLOCK, code: code("<Stack gap=\"region\"><Grid kind=\"sections\" /></Stack>") },
      { filename: BLOCK, code: code("<Grid kind=\"cards\"><Cluster gap=\"identity\" /></Grid>") },
      // a non-literal gap has no role
      { filename: BLOCK, code: code("<Stack gap=\"section\"><Stack gap={gap} /></Stack>") },
      { filename: BLOCK, code: code("<Stack gap={gap}><Stack gap=\"region\" /></Stack>") },
      // a plain element in between stops the comparison
      { filename: BLOCK, code: code("<Stack gap=\"row\"><div><Stack gap=\"region\" /></div></Stack>") },
      // a SurfaceCard, Drawer or Dialog is a reset
      { filename: BLOCK, code: code("<Stack gap=\"row\"><SurfaceCard label=\"Run\"><Stack gap=\"section\" /></SurfaceCard></Stack>") },
      { filename: BLOCK, code: code("<Drawer title=\"Edit\"><Stack gap=\"section\"><Input label=\"Name\" /></Stack></Drawer>") },
      { filename: BLOCK, code: code("<Dialog title=\"Edit\"><Stack gap=\"section\" /></Dialog>") },
      // a field stack is correct in a Form, a Fieldset and a Drawer
      { filename: BLOCK, code: code("<Form><Stack gap=\"row\"><Input label=\"Name\" /><Select label=\"Role\" /></Stack></Form>") },
      { filename: BLOCK, code: code("<Fieldset><Stack gap=\"row\"><Field label=\"A\" /><G.Input label=\"B\" /></Stack></Fieldset>") },
      { filename: BLOCK, code: code("<Form>{ok && <Stack gap=\"row\"><Input label=\"Name\" /></Stack>}</Form>") },
      // a form on a page is a Section and a Form (or a Fieldset): the section's gap is its head to its body
      { filename: BLOCK, code: code("<Section><Form><Stack gap=\"row\"><Input label=\"Name\" /></Stack></Form></Section>") },
      { filename: BLOCK, code: code("<Section>{ok && <Fieldset />}</Section>") },
      // a form of groups: the groups stand a section apart
      { filename: BLOCK, code: code("<Form><Fieldset /><Fieldset /></Form>") },
      { filename: BLOCK, code: code("<Form><Section /><Section /></Form>") },
      // a row stack or a form grid repeats the form's own step
      { filename: BLOCK, code: code("<Form><Stack gap=\"row\"><Input label=\"Name\" /><Text>Hi</Text></Stack></Form>") },
      { filename: BLOCK, code: code("<Fieldset><Grid kind=\"form\" /></Fieldset>") },
      { filename: BLOCK, code: code("<Dialog title=\"Edit\"><Stack gap=\"row\"><Input label=\"Name\" /><Grid kind=\"form\" /></Stack></Dialog>") },
      // a list with no head is one block
      { filename: BLOCK, code: code("<Stack gap=\"row\"><Text>Hi</Text><Section kind=\"list\" ariaLabel=\"Steps\" items={items} empty={null} /></Stack>") },
      // fields beside a section are groups
      { filename: BLOCK, code: code("<Stack gap=\"section\"><RadioGroup label=\"Plan\" /><RadioGroup label=\"Term\" /><Section /></Stack>") },
      // the fields of a dialog stand a row apart; one field spaces nothing
      { filename: BLOCK, code: code("<Dialog title=\"Edit\"><Stack gap=\"row\"><Input label=\"Name\" /><Input label=\"Mail\" /><Button>Send</Button></Stack></Dialog>") },
      // main-rail is compared with nothing, in either direction
      { filename: BLOCK, code: code("<Grid kind=\"main-rail\" rail={<Stack gap=\"region\" />}><Stack gap=\"region\" /></Grid>") },
      { filename: BLOCK, code: code("<Stack gap=\"region\"><Grid kind=\"main-rail\" /></Stack>") },
      // an element not from the Grammar is not judged
      { filename: BLOCK, code: "import { Stack } from \"./mine\"\nexport const A = () => <Stack gap=\"row\"><Stack gap=\"region\" /></Stack>" },
      // a script is not product source
      { filename: SCRIPT, code: code("<Stack gap=\"row\"><Stack gap=\"region\" /></Stack>") },
    ],
    invalid: [
      // the Form is exempt in a Section only: a plain section stack there, or a form in a row stack, is still too wide
      { filename: BLOCK, code: code("<Section><Stack gap=\"section\"><Input label=\"Name\" /></Stack></Section>"), errors: [wide] },
      // equal and wider, direct
      { filename: BLOCK, code: code("<Stack gap=\"row\"><Stack gap=\"row\" /></Stack>"), errors: [wide] },
      { filename: BLOCK, code: code("<Stack gap=\"inline\"><Cluster gap=\"section\" /></Stack>"), errors: [wide] },
      { filename: BLOCK, code: code("<Stack gap=\"section\"><G.Stack gap=\"section\"><Text>A</Text></G.Stack></Stack>"), errors: [wide] },
      // through a fragment, a condition, && and map
      { filename: BLOCK, code: code("<Stack gap=\"row\"><><Stack gap=\"row\" /></></Stack>"), errors: [wide] },
      { filename: BLOCK, code: code("<Stack gap=\"row\">{ok ? <Stack gap=\"section\" /> : null}</Stack>"), errors: [wide] },
      { filename: BLOCK, code: code("<Stack gap=\"row\">{ok && <Stack gap=\"row\" />}</Stack>"), errors: [wide] },
      { filename: BLOCK, code: code("<Stack gap=\"row\">{items.map((item) => <Stack key={item} gap=\"row\" />)}</Stack>"), errors: [wide] },
      { filename: BLOCK, code: code("<Stack gap=\"row\">{items.map((item) => { return <Stack key={item} gap=\"section\" /> })}</Stack>"), errors: [wide] },
      { filename: BLOCK, code: code("<Stack gap=\"row\"><Fragment><Stack gap=\"row\" /></Fragment></Stack>"), errors: [wide] },
      // Section is always row
      { filename: BLOCK, code: code("<Section><Section /></Section>"), errors: [wide] },
      { filename: BLOCK, code: code("<Stack gap=\"row\"><Section kind=\"list\" /></Stack>"), errors: [wide] },
      // PaneSection default inline
      { filename: BLOCK, code: code("<PaneSection><Cluster gap=\"inline\" /></PaneSection>"), errors: [wide] },
      // Grid by kind, Form, Fieldset
      { filename: BLOCK, code: code("<Stack gap=\"row\"><Grid kind=\"form\" /></Stack>"), errors: [wide] },
      { filename: BLOCK, code: code("<Stack gap=\"section\"><Grid kind=\"pair\" /></Stack>"), errors: [wide] },
      { filename: BLOCK, code: code("<Stack gap=\"row\"><Form /></Stack>"), errors: [wide] },
      // a section stack of non-field children in a section stack
      { filename: BLOCK, code: code("<Stack gap=\"section\"><Stack gap=\"section\"><Text>A</Text></Stack></Stack>"), errors: [wide] },
      // a field stack in a plain section stack is not the exemption
      { filename: BLOCK, code: code("<Stack gap=\"section\"><Stack gap=\"section\"><Input label=\"Name\" /></Stack></Stack>"), errors: [wide] },
      // a stack of section gap mixing fields and other children in a Form
      { filename: BLOCK, code: code("<Form><Stack gap=\"section\"><Input label=\"Name\" /><Text>Hi</Text></Stack></Form>"), errors: [wide] },
      // the fields of a form stand a row apart, wherever the stack stands
      { filename: BLOCK, code: code("<Dialog title=\"Edit\"><Stack gap=\"section\"><Input label=\"Name\" /><Input label=\"Mail\" /><Button>Send</Button></Stack></Dialog>"), errors: [{ messageId: "fields" }] },
      { filename: BLOCK, code: code("<Form><Stack gap=\"region\"><Input label=\"Name\" />{ok ? <Select label=\"Role\" /> : null}</Stack></Form>"), errors: [{ messageId: "fields" }] },
      // the region ceiling
      { filename: BLOCK, code: code("<Stack gap=\"region\"><Stack gap=\"region\" /></Stack>"), errors: [wide] },
      // identity cannot hold an identity child
      { filename: BLOCK, code: code("<Cluster gap=\"identity\"><Cluster gap=\"identity\" /></Cluster>"), errors: [wide] },
    ],
  })
})

test("cards, the ends of a row and a titled body are read by what their gap parts", () => {
  plainTester().run("gap-proximity", gapProximity, {
    valid: [
      // the card gap is 16 or wider
      { filename: BLOCK, code: code("<Grid kind=\"cards\"><Stack gap=\"inline\" /></Grid>") },
      { filename: BLOCK, code: code("<Grid kind=\"cards\" gap=\"card\"><Stack gap=\"inline\" /></Grid>") },
      { filename: BLOCK, code: code("<Grid kind=\"cards\" gap={gap}><Stack gap=\"row\" /></Grid>") },
      { filename: BLOCK, code: code("<Section><Grid kind=\"cards\" /></Section>") },
      { filename: BLOCK, code: code("<Stack gap=\"inline\"><Text>A</Text><Text>B</Text><Grid kind=\"cards\" /></Stack>") },
      // the free room parts the two ends
      { filename: BLOCK, code: code("<Cluster gap=\"inline\" justify=\"between\"><Button>Back</Button><Cluster gap=\"inline\" /></Cluster>") },
      // a title and its body
      { filename: BLOCK, code: code("<Stack gap=\"inline\"><Text role=\"label.item\">Steps</Text><Stack gap=\"section\" /></Stack>") },
      { filename: BLOCK, code: code("<Stack gap=\"inline\"><G.Heading level={3}>Steps</G.Heading><Grid kind=\"form\" /></Stack>") },
    ],
    invalid: [
      { filename: BLOCK, code: code("<Grid kind=\"cards\"><Stack gap=\"row\" /></Grid>"), errors: [wide] },
      { filename: BLOCK, code: code("<Grid kind=\"cards\" gap=\"inline\"><Stack gap=\"inline\" /></Grid>"), errors: [wide] },
      { filename: BLOCK, code: code("<Stack gap=\"inline\"><Grid kind=\"cards\" gap=\"inline\" /></Stack>"), errors: [wide] },
      // a row that does not part its ends
      { filename: BLOCK, code: code("<Cluster gap=\"inline\"><Cluster gap=\"inline\" /></Cluster>"), errors: [wide] },
      // a row of the same step under a stack's own is no title row
      { filename: BLOCK, code: code("<Stack gap=\"inline\"><Cluster gap=\"inline\" /><Text>A</Text></Stack>"), errors: [wide] },
      // no title, a plain text, a body of the title's own step, more than one body
      { filename: BLOCK, code: code("<Stack gap=\"inline\"><Text>A</Text><Stack gap=\"section\" /></Stack>"), errors: [wide] },
      { filename: BLOCK, code: code("<Stack gap=\"inline\"><Text role=\"label.item\">A</Text><Stack gap=\"inline\" /></Stack>"), errors: [wide] },
      { filename: BLOCK, code: code("<Stack gap=\"inline\"><Text role=\"label.item\">A</Text><Stack gap=\"row\" /><Text>B</Text></Stack>"), errors: [wide] },
      { filename: BLOCK, code: code("<Stack gap=\"row\"><Text role=\"label.item\">A</Text><Stack gap=\"section\" /></Stack>"), errors: [wide] },
    ],
  })
})

test("side-by-side sections of a pane stand at the pane's own section gap, and nothing else does", () => {
  plainTester().run("gap-proximity", gapProximity, {
    valid: ["pair", "sections", "featured"].map((kind) => ({ filename: BLOCK, code: code(`<PaneSection gap="section"><Grid kind="${kind}" /></PaneSection>`) })),
    invalid: [
      { filename: BLOCK, code: code("<PaneSection><Grid kind=\"pair\" /></PaneSection>"), errors: [wide] },
      { filename: BLOCK, code: code("<PaneSection gap=\"row\"><Grid kind=\"pair\" /></PaneSection>"), errors: [wide] },
      { filename: BLOCK, code: code("<PaneSection gap=\"section\"><Stack gap=\"section\"><Text>A</Text></Stack></PaneSection>"), errors: [wide] },
      { filename: BLOCK, code: code("<PaneSection gap=\"row\"><Grid kind=\"form\" /></PaneSection>"), errors: [wide] },
      { filename: BLOCK, code: code("<Section><Grid kind=\"pair\" /></Section>"), errors: [wide] },
    ],
  })
})

test("the message asks only for a gap the component's type takes", () => {
  /** The values of a `gap` type in the Grammar's source. */
  const taken = (file: string, type: RegExp): string[] => [...(type.exec(readFileSync(resolve(import.meta.dirname, "../../../../grammar/src", file), "utf8"))?.[1] ?? "").matchAll(/"(\w+)"/g)].map((found) => found[1] ?? "")
  const gaps = {
    PaneSection: taken("core/frame/PaneSection/index.tsx", /readonly gap\?: ([^\n]+)/),
    Stack: ["identity", "inline", "row", "section", "region"],
    Cluster: ["identity", "inline", "row", "section"],
  }
  assert.deepEqual(taken("core/frame/Cluster/index.tsx", /type ClusterGap = Exclude<GapRole, ([^>]+)>/), ["region"])
  const linter = new Linter({ cwd: at("") })
  const open = (name: string, gap: string): string => `<${name}${gap === "" ? "" : ` gap="${gap}"`}`
  const kinds = [...Object.entries(gaps).flatMap(([name, all]) => all.map((gap) => [name, gap] as const)), ["Section", ""], ["Form", ""], ["Grid kind=\"form\"", ""], ["Grid kind=\"pair\"", ""], ["Grid kind=\"cards\"", ""]] as const
  let asked = 0
  for (const [parent, outer] of kinds) for (const [child, inner] of kinds) {
    const text = code(`${open(parent, outer)}>${open(child, inner)} /></${parent.split(" ")[0] ?? ""}>`)
    const found = linter.verify(text, [{ files: ["**/*.tsx"], languageOptions: { parser }, settings: { starci: { hfs: fixtureHfs() } }, plugins: { law: { rules: { gap: gapProximity } } }, rules: { "law/gap": "error" } }], { filename: BLOCK })
    assert.ok(found.every((one) => !one.fatal && one.ruleId !== null), found[0]?.message)
    for (const { message } of found) for (const [, name = "", gap = ""] of message.matchAll(/ive (?:the )?`([^`]+)`(?: around it)? gap="(\w+)"/g)) {
      asked += 1
      assert.ok((gaps as Record<string, readonly string[]>)[name]?.includes(gap), `${name} takes no gap="${gap}": ${message}`)
    }
  }
  assert.ok(asked > 20, "the messages were read")
})

test("the message gives the step to take", () => {
  plainTester().run("gap-proximity", gapProximity, {
    valid: [],
    invalid: [
      { filename: BLOCK, code: code("<Stack gap=\"section\"><Stack gap=\"section\" /></Stack>"), errors: [{ messageId: "wide", data: { child: "Stack", childRole: "section", childPixels: 32, parentPixels: 32, parent: "Stack", parentRole: "section", advice: "Give `Stack` gap=\"row\", or give the `Stack` around it gap=\"region\"." } }] },
      { filename: BLOCK, code: code("<PaneSection gap=\"row\"><Grid kind=\"pair\" /></PaneSection>"), errors: [{ messageId: "wide", data: { child: "Grid kind=\"pair\"", childRole: "section", childPixels: 32, parent: "PaneSection", parentRole: "row", parentPixels: 16, advice: "Give the `PaneSection` around it gap=\"section\"." } }] },
      { filename: BLOCK, code: code("<Section><Section /></Section>"), errors: [{ messageId: "wide", data: { child: "Section", childRole: "row", childPixels: 16, parent: "Section", parentRole: "row", parentPixels: 16, advice: "Neither takes a gap that fits: do not nest `Section` in `Section`." } }] },
      { filename: BLOCK, code: code("<Cluster gap=\"identity\"><Cluster gap=\"identity\" /></Cluster>"), errors: [{ messageId: "wide", data: { child: "Cluster", childRole: "identity", childPixels: 4, parent: "Cluster", parentRole: "identity", parentPixels: 4, advice: "Give the `Cluster` around it gap=\"inline\"." } }] },
    ],
  })
})
