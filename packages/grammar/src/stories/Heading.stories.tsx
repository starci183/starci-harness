import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Leaves/Heading" }
export default meta
type Story = StoryObj

/** Heading levels 1–4, site scales, visually hidden heading, and loading skeleton. */
export const States: Story = {
    render: () => (
        <Matrix>
            <State label="Outline levels 1 to 4" direction="column">
                <G.Stack gap="row">
                    <G.Heading level={1}>Tổng quan vận hành tháng 11</G.Heading>
                    <G.Heading level={2}>Đơn hàng chờ phê duyệt</G.Heading>
                    <G.Heading level={3}>Chi nhánh TP.HCM</G.Heading>
                    <G.Heading level={4}>Chi tiết đối soát công nợ</G.Heading>
                </G.Stack>
            </State>
            <State label="Loading parity" direction="column">
                <G.Heading level={2} isLoading>
                    Đang tải tiêu đề phần
                </G.Heading>
            </State>
        </Matrix>
    ),
}
