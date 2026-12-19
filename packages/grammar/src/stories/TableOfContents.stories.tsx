import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State, noop } from "./fixtures.js"

const meta: Meta = { title: "Catalog/TableOfContents" }
export default meta
type Story = StoryObj

const ITEMS = [
    { id: "overview", label: "Tổng quan vận hành", meta: "01" },
    { id: "approvals", label: "Quy trình duyệt hoàn tiền", meta: "02" },
    { id: "audit", label: "Nhật ký kiểm tra", meta: "03" },
] as const

/** Rail and compact bar modes of TableOfContents. */
export const States: Story = {
    render: () => (
        <Matrix maxWidth={640}>
            <State label="Rail outline" direction="column">
                <G.TableOfContents
                    title="Trong tài liệu này"
                    items={ITEMS}
                    activeId="approvals"
                    onActiveChange={noop}
                />
            </State>
            <State label="Phone bar mode" direction="column">
                <G.TableOfContents
                    title="In this section"
                    kind="bar"
                    items={ITEMS}
                    activeId="overview"
                    onActiveChange={noop}
                />
            </State>
        </Matrix>
    ),
}
