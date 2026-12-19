import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Marketing/Marquee" }
export default meta
type Story = StoryObj

const CUSTOMERS = [
    "Hoa Mộc Spa",
    "Bếp Nhà",
    "Lotus Dental",
    "Tiệm Cà Phê Sáu",
    "An Phát Logistics",
    "Sao Mai Studio",
    "Minh Long Auto",
] as const

/** Continuous strip of badges and interactive links (duplicate lane stays aria-hidden and inert). */
export const Default: Story = {
    render: () => (
        <Matrix maxWidth={960}>
            <State label="Customer names" direction="column">
                <G.Marquee label="Doanh nghiệp đang sử dụng NIVO">
                    {CUSTOMERS.map((name) => (
                        <G.Badge key={name} tone="neutral">{name}</G.Badge>
                    ))}
                </G.Marquee>
            </State>
            <State label="Interactive links (cloned track stays out of tab order)" direction="column">
                <G.Marquee label="Câu chuyện khách hàng">
                    {CUSTOMERS.slice(0, 4).map((name) => (
                        <G.Link key={name} href={`#${encodeURIComponent(name)}`}>{name}</G.Link>
                    ))}
                </G.Marquee>
            </State>
        </Matrix>
    ),
}
