import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Catalog/VerticalScrollRegion" }
export default meta
type Story = StoryObj

const ENTRIES = [
    "09:05 - Lan Anh confirmed spa appointment #BK-102",
    "09:12 - Refund proposal drafted for order #NV-2041",
    "09:18 - Inventory check passed for Branch Q1",
    "09:24 - Daily summary scheduled for 18:00",
    "09:31 - New inquiry routed to Billing Desk",
    "09:40 - Payment batch reconciled with zero variance",
] as const

/** Scrollable and static modes of VerticalScrollRegion. */
export const States: Story = {
    render: () => (
        <Matrix maxWidth={560}>
            <State label="Scrollable region (bounded height)" direction="column">
                <div style={{ height: "10rem", display: "flex", flexDirection: "column" }}>
                    <G.VerticalScrollRegion isScrollable aria-label="Activity feed">
                        <G.Stack gap="row">
                            {ENTRIES.map((line) => (
                                <G.Text key={line}>{line}</G.Text>
                            ))}
                        </G.Stack>
                    </G.VerticalScrollRegion>
                </div>
            </State>
            <State label="Non-scrollable flow" direction="column">
                <G.VerticalScrollRegion isScrollable={false}>
                    <G.Stack gap="row">
                        {ENTRIES.slice(0, 3).map((line) => (
                            <G.Text key={line}>{line}</G.Text>
                        ))}
                    </G.Stack>
                </G.VerticalScrollRegion>
            </State>
        </Matrix>
    ),
}
