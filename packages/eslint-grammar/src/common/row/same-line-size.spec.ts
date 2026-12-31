/**
 * Twin tests for the same line size law (`FE_SAME_LINE_SIZE`).
 *
 *   node --test src/row/same-line-size.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, plainTester } from "../../../../eslint-canon-fe/fixtures/tester.ts"
import { rules, sameLineSize } from "./same-line-size.ts"

const BLOCK = at("apps/web/src/components/blocks/Runs/component.tsx")
const SCRIPT = at("scripts/build.tsx")
const IMPORT = "import { Badge, Chip, Cluster, StatusDot, Text } from \"@starci/grammar\"\n"

test("the law publishes one rule and it is an error", () => {
  assert.deepEqual(Object.keys(rules), ["same-line-size"])
})

test("FE_SAME_LINE_SIZE: Texts of one Cluster with different sizes are red", () => {
  plainTester().run("same-line-size", sameLineSize, {
    valid: [
      // `Text` has no `size`: the type says so, and the line is not judged by it
      { filename: BLOCK, code: IMPORT + "export const A = () => <Cluster><Text size=\"lg\">A</Text><Text role=\"caption\">B</Text></Cluster>" },
      { filename: BLOCK, code: IMPORT + "export const A = () => <Cluster><Text isStrong>A</Text><Text>B</Text></Cluster>" },
      { filename: BLOCK, code: IMPORT + "export const A = () => <Cluster><Text role=\"body\">A</Text><Text>B</Text></Cluster>" },
      { filename: BLOCK, code: IMPORT + "export const A = () => <Cluster><Text role=\"label.item\">A</Text><Text role=\"label.item\" tone=\"muted\">B</Text></Cluster>" },
      // sm is the same 14 step as md
      { filename: BLOCK, code: IMPORT + "export const A = () => <Cluster><Text>A</Text><Text role=\"label.item\" tone=\"muted\">B</Text></Cluster>" },
      { filename: BLOCK, code: IMPORT + "export const A = () => <Cluster><Text role=\"label.item\">A</Text><Text role=\"body\">B</Text></Cluster>" },
      // a Badge, a StatusDot and a Chip are exempt
      { filename: BLOCK, code: IMPORT + "export const A = () => <Cluster><Text>A</Text><Badge>New</Badge><StatusDot>Live</StatusDot><Chip>x</Chip><Text>B</Text></Cluster>" },
      // a size that is not a literal is skipped
      { filename: BLOCK, code: IMPORT + "export const A = () => <Cluster><Text>A</Text><Text role={role}>B</Text></Cluster>" },
      { filename: BLOCK, code: IMPORT + "export const A = () => <Cluster><Text>A</Text><Text {...rest}>B</Text></Cluster>" },
      // separate lines are separate clusters
      { filename: BLOCK, code: IMPORT + "export const A = () => <Cluster><Cluster><Text>A</Text></Cluster><Cluster><Text role=\"label.item\">B</Text></Cluster></Cluster>" },
      // a Text with one run
      { filename: BLOCK, code: IMPORT + "export const A = () => <Text>Total <Text isStrong>12</Text></Text>" },
      { filename: SCRIPT, code: IMPORT + "export const A = () => <Cluster><Text>A</Text><Text role=\"label.item\">B</Text></Cluster>" },
      // a role states its step: caption is the 12 step, label.item and body the 14 step
      { filename: BLOCK, code: IMPORT + "export const A = () => <Cluster><Text role=\"caption\">A</Text><Text role=\"badge\">B</Text></Cluster>" },
      // a figure's lighter unit is the figure's own `unit`: one Text, one line
      { filename: BLOCK, code: IMPORT + "export const A = () => <Text role=\"figure\" tabular unit=\"/tháng\">490.000đ</Text>" },
      { filename: BLOCK, code: IMPORT + "export const A = () => <Text role=\"display.figure\" unit={plan.unit}>{plan.price}</Text>" },
      { filename: BLOCK, code: IMPORT + "export const A = () => <Cluster><Text role=\"figure\" unit=\"người\">12</Text><Badge>+2</Badge></Cluster>" },
      // a role that is not a literal is left to the compiler
      { filename: BLOCK, code: IMPORT + "export const A = () => <Text role={role} unit=\"/tháng\">490.000đ</Text>" },
    ],
    invalid: [
      { filename: BLOCK, code: IMPORT + "export const A = () => <Cluster><Text role=\"body\">A</Text><Text role=\"caption\">B</Text></Cluster>", errors: [{ messageId: "mixed" }] },
      { filename: BLOCK, code: IMPORT + "export const A = () => <Cluster><Text>A</Text><Text role=\"caption\">B</Text></Cluster>", errors: [{ messageId: "mixed" }] },
      { filename: BLOCK, code: IMPORT + "export const A = () => <Cluster><Text role=\"figure\">12</Text><Text role=\"caption\" tone=\"muted\">runs</Text></Cluster>", errors: [{ messageId: "unit" }] },
      { filename: BLOCK, code: IMPORT + "export const A = () => <Cluster><Text role=\"label.item\">A</Text><Badge>New</Badge><Text role=\"caption\">B</Text><Text role=\"figure\">C</Text></Cluster>", errors: [{ messageId: "mixed" }, { messageId: "mixed" }] },
      { filename: BLOCK, code: IMPORT + "export const A = () => <Cluster><Text>A</Text>{show && <Text role=\"caption\">B</Text>}</Cluster>", errors: [{ messageId: "mixed" }] },
      { filename: BLOCK, code: IMPORT + "export const A = () => <Text>Total <Text role=\"figure\">12</Text></Text>", errors: [{ messageId: "mixed" }] },
      // a smaller Text inside or beside a figure is the unit written by hand: the message names `unit`
      { filename: BLOCK, code: IMPORT + "export const A = () => <Text role=\"figure\" tabular>{price}<Text as=\"span\" role=\"body\" tone=\"muted\">{unit}</Text></Text>", errors: [{ messageId: "unit", data: { size: "14", first: "figure" } }] },
      { filename: BLOCK, code: IMPORT + "export const A = () => <Cluster><Text role=\"display.figure\">490.000đ</Text><Text role=\"caption\">/tháng</Text></Cluster>", errors: [{ messageId: "unit", data: { size: "12", first: "display.figure" } }] },
      // `unit` belongs to a figure: on body, a caption or no role it would mix two sizes on one line
      { filename: BLOCK, code: IMPORT + "export const A = () => <Text unit=\"/tháng\">490.000đ</Text>", errors: [{ messageId: "unitRole", data: { role: "body" } }] },
      { filename: BLOCK, code: IMPORT + "export const A = () => <Text role=\"caption\" unit=\"giờ\">3</Text>", errors: [{ messageId: "unitRole", data: { role: "caption" } }] },
      { filename: BLOCK, code: IMPORT + "export const A = () => <Text role=\"title.section\" unit=\"/tháng\">Gói PRO</Text>", errors: [{ messageId: "unitRole", data: { role: "title.section" } }] },
    ],
  })
})
