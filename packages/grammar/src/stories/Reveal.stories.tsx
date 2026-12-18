import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix } from "./fixtures.js"

const meta: Meta = { title: "Marketing/Reveal" }
export default meta
type Story = StoryObj

const Card = ({ title, body }: { readonly title: string; readonly body: string }) => (
    <G.SurfaceCard>
        <G.Heading level={3}>{title}</G.Heading>
        <G.Text tone="muted">{body}</G.Text>
    </G.SurfaceCard>
)

/** Single block rise and staggered grid reveal. */
export const DefaultAndStagger: Story = {
    render: () => (
        <Matrix maxWidth={960}>
            <G.Reveal>
                <Card title="Vận hành gọn trong một khung" body="Mọi yêu cầu từ khách hàng đều vào đúng hàng chờ và có người phụ trách." />
            </G.Reveal>
            <G.Reveal kind="stagger">
                <G.Grid kind="cards" columns={3}>
                    <Card title="Tiếp nhận" body="Gom tin nhắn từ Zalo, Facebook và Website về một chỗ." />
                    <Card title="Xử lý" body="Nhân viên và trợ lý phối hợp báo giá theo quy trình." />
                    <Card title="Chốt đơn" body="Tự động lưu lịch sử và nhắc lịch chăm sóc sau bán." />
                </G.Grid>
            </G.Reveal>
        </Matrix>
    ),
}

/** Early-finishing rise (`finishBy="10vh"`) for bands already near the top of the viewport. */
export const FinishBy: Story = {
    render: () => (
        <Matrix maxWidth={960}>
            <G.Reveal finishBy="10vh">
                <Card title="Hoàn tất sớm ở 10vh" body="Khối hiển thị rõ ngay khi vừa cuộn vào màn hình." />
            </G.Reveal>
        </Matrix>
    ),
}
