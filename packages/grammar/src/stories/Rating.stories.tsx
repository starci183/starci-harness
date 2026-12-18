import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State, noop } from "./fixtures.js"

const meta: Meta = { title: "Catalog/Rating" }
export default meta
type Story = StoryObj

/** Interactive, read-only fractional, disabled and loading states of Rating. */
export const States: Story = {
    render: () => (
        <Matrix maxWidth={560}>
            <State label="Interactive (defaultValue=4)" direction="column">
                <G.Rating label="Đánh giá chất lượng hỗ trợ" defaultValue={4} valueLabel={(v, m) => `${String(v)} / ${String(m)}`} onChange={noop} />
            </State>
            <State label="Read-only fractional (4.5 / 5)" direction="column">
                <G.Rating label="Average customer score" value={4.5} valueLabel={(v, m) => `${String(v)} out of ${String(m)}`} isReadOnly />
            </State>
            <State label="Loading" direction="column">
                <G.Rating label="Đánh giá chất lượng hỗ trợ" valueLabel={(v, m) => `${String(v)} / ${String(m)}`} isLoading />
            </State>
        </Matrix>
    ),
}
