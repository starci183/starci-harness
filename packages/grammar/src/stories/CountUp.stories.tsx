import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix } from "./fixtures.js"

const meta: Meta = { title: "Marketing/CountUp" }
export default meta
type Story = StoryObj

/** Whole numbers with suffix, percentages, and localized decimals (real text from the first byte). */
export const Default: Story = {
    render: () => (
        <Matrix maxWidth={960}>
            <G.Grid kind="cards" columns={3}>
                <G.SurfaceCard>
                    <span style={{ fontSize: "var(--grammar-text-5xl)", fontWeight: 500 }}>
                        <G.CountUp value={12400} locale="vi" suffix="+" />
                    </span>
                    <G.Text tone="muted">Cửa hàng đang chờ triển khai</G.Text>
                </G.SurfaceCard>
                <G.SurfaceCard>
                    <span style={{ fontSize: "var(--grammar-text-5xl)", fontWeight: 500 }}>
                        <G.CountUp value={0.98} locale="en" format={{ style: "percent" }} />
                    </span>
                    <G.Text tone="muted">Requests answered within one minute</G.Text>
                </G.SurfaceCard>
                <G.SurfaceCard>
                    <span style={{ fontSize: "var(--grammar-text-5xl)", fontWeight: 500 }}>
                        <G.CountUp value={4.9} locale="vi" format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }} />
                    </span>
                    <G.Text tone="muted">Điểm đánh giá trung bình</G.Text>
                </G.SurfaceCard>
            </G.Grid>
        </Matrix>
    ),
}
