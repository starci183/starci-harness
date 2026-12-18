import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Compositions/Footer" }
export default meta
type Story = StoryObj

const GROUPS = [
    {
        id: "platform",
        label: "Nền tảng",
        links: [
            { id: "overview", label: "Tổng quan", href: "/platform" },
            { id: "workflows", label: "Quy trình tự động", href: "/workflows" },
            { id: "security", label: "Bảo mật & Phân quyền", href: "/security" },
        ],
    },
    {
        id: "resources",
        label: "Tài nguyên",
        links: [
            { id: "guides", label: "Hướng dẫn triển khai", href: "/guides" },
            { id: "changelog", label: "Nhật ký phát hành", href: "/changelog" },
            { id: "support", label: "Trung tâm hỗ trợ", href: "/support" },
        ],
    },
    {
        id: "company",
        label: "Công ty",
        links: [
            { id: "about", label: "Về chúng tôi", href: "/about" },
            { id: "contact", label: "Liên hệ", href: "/contact" },
        ],
    },
] as const

/** Footer states: default directory layout and brandPlacement="last" with muted links. */
export const States: Story = {
    render: () => (
        <Matrix>
            <State label="Default footer" direction="column">
                <G.Footer
                    label="Chân trang sản phẩm"
                    brand={<G.Text isStrong>NIVO Operations</G.Text>}
                    groups={GROUPS}
                    legal={<G.Text tone="muted">2026 NIVO. Bảo lưu mọi quyền.</G.Text>}
                />
            </State>
            <State label="Brand last with columns" direction="column">
                <G.Footer
                    label="Chân trang công khai"
                    brand={<G.Text isStrong>NIVO Operations</G.Text>}
                    groups={GROUPS}
                    columns={3}
                    brandPlacement="last"
                    legal={<G.Text tone="muted">Điều khoản sử dụng và Chính sách bảo mật.</G.Text>}
                />
            </State>
        </Matrix>
    ),
}
