import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State, noop } from "./fixtures.js"

const meta: Meta = { title: "Navigation & Data/ProportionBar" }
export default meta
type Story = StoryObj

const parts: ReadonlyArray<G.ProportionBarPart> = [
    { id: "paid", label: "Đã thu đúng hạn", value: 64, valueLabel: "64 triệu", tone: "success" },
    { id: "pending", label: "Sắp đến hạn", value: 22, valueLabel: "22 triệu", tone: "warning" },
    { id: "overdue", label: "Quá hạn", value: 14, valueLabel: "14 triệu", tone: "danger" },
]

const failure: G.ErrorData = {
    message: "Không tải được cơ cấu công nợ",
    description: "Thử tải lại dữ liệu tổng hợp.",
    actionLabel: "Thử lại",
    onAction: noop,
}

/** Default and size variants (`sm`, `md`, `lg`) with semantic tones and real figures. */
export const Sizes: Story = {
    render: () => (
        <Matrix maxWidth={640}>
            <State label="Default (md, 8px)" direction="column">
                <G.ProportionBar label="Công nợ theo trạng thái" parts={parts} empty={<G.EmptyNotice message="Chưa có công nợ" />} />
            </State>
            <State label="Small (sm, 4px)" direction="column">
                <G.ProportionBar label="Công nợ cỡ nhỏ" parts={parts} size="sm" empty={<G.EmptyNotice message="Chưa có công nợ" />} />
            </State>
            <State label="Large (lg, 12px)" direction="column">
                <G.ProportionBar label="Công nợ cỡ lớn" parts={parts} size="lg" empty={<G.EmptyNotice message="Chưa có công nợ" />} />
            </State>
        </Matrix>
    ),
}

/** Empty and error states. */
export const EmptyAndError: Story = {
    render: () => (
        <Matrix maxWidth={640}>
            <State label="Empty" direction="column">
                <G.ProportionBar label="Công nợ trống" parts={[]} empty={<G.EmptyNotice message="Chưa có công nợ trong kỳ này" />} />
            </State>
            <State label="Error" direction="column">
                <G.ProportionBar label="Công nợ lỗi" parts={parts} error={failure} empty={<G.EmptyNotice message="Trống" />} />
            </State>
        </Matrix>
    ),
}

/** Loading state draws a shimmering track with skeleton legend rows. */
export const Loading: Story = {
    render: () => (
        <Matrix maxWidth={640}>
            <State label="Loading" direction="column">
                <G.ProportionBar label="Công nợ đang tải" parts={parts} isLoading empty={<G.EmptyNotice message="Trống" />} />
            </State>
        </Matrix>
    ),
}
