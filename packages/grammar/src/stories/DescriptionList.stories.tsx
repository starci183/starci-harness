import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Compositions/Description list" }
export default meta
type Story = StoryObj

const ORDER_FACTS = [
    { id: "code", term: "Mã đơn hàng", description: "ORD-2026-0418" },
    { id: "customer", term: "Khách hàng", description: "Công ty TNHH Minh Châu" },
    { id: "owner", term: "Phụ trách", description: "Nguyễn Thu Hà" },
    { id: "total", term: "Tổng giá trị", description: "18.450.000 đ" },
] as const

/** DescriptionList states: divided rows, compact density, inside a SurfaceCard, and loading parity. */
export const States: Story = {
    render: () => (
        <Matrix>
            <State label="Divided rows in a Section" direction="column">
                <G.Section title="Thông tin đơn hàng">
                    <G.DescriptionList items={ORDER_FACTS} isDivided />
                </G.Section>
            </State>
            <State label="Compact density inside a SurfaceCard" direction="column">
                <G.SurfaceCard label="Hồ sơ thanh toán">
                    <G.DescriptionList items={ORDER_FACTS} isDivided density="compact" />
                </G.SurfaceCard>
            </State>
            <State label="Loading parity" direction="column">
                <G.Section title="Đang tải thông tin đơn hàng">
                    <G.DescriptionList items={ORDER_FACTS} isDivided isLoading />
                </G.Section>
            </State>
        </Matrix>
    ),
}
