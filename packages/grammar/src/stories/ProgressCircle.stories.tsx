import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Catalog/ProgressCircle" }
export default meta
type Story = StoryObj

/** Determinate rings, indeterminate ring and sizes of ProgressCircle. */
export const States: Story = {
    render: () => (
        <Matrix maxWidth={560}>
            <State label="Determinate values" direction="row">
                <G.ProgressCircle label="Đang tải tệp đính kèm (25%)" value={25} size="sm" />
                <G.ProgressCircle label="Đang tải tệp đính kèm (65%)" value={65} size="md" />
                <G.ProgressCircle label="Hoàn tất đồng bộ (100%)" value={100} size="lg" />
            </State>
            <State label="Indeterminate" direction="row">
                <G.ProgressCircle label="Đang xử lý yêu cầu" isIndeterminate size="md" />
            </State>
        </Matrix>
    ),
}
