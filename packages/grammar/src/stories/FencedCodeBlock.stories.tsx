import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Content/Fenced code block" }
export default meta
type Story = StoryObj

const SAMPLE_TS = [
    "export const reconcileOrder = (total: number, paid: number) => {",
    "    const delta = total - paid",
    "    return { status: delta === 0 ? \"settled\" : \"pending\", delta }",
    "}",
].join("\n")

/** FencedCodeBlock with language label, file path, line numbers, highlighted lines, and note. */
export const States: Story = {
    render: () => (
        <Matrix>
            <State label="With path, line numbers, and highlighted line" direction="column">
                <G.FencedCodeBlock
                    language="ts"
                    path="src/modules/orders/reconcile.ts"
                    code={SAMPLE_TS}
                    lineNumbers
                    highlightLines={[[2, 3]]}
                    note="Hàm đối soát chạy ở tầng dịch vụ trước khi ghi sổ."
                />
            </State>
            <State label="Plain snippet without line numbers" direction="column">
                <G.FencedCodeBlock language="bash" code="npx starci app check --gate lint" />
            </State>
        </Matrix>
    ),
}
