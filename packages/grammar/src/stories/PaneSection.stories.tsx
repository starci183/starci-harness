import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { noop } from "./fixtures.js"

const meta: Meta = { title: "Frames/PaneSection" }
export default meta
type Story = StoryObj

const failure: G.ErrorData = {
    message: "Không tải được chi tiết đơn hàng",
    description: "Kiểm tra kết nối mạng và thử lại sau ít phút.",
    actionLabel: "Thử lại",
    onAction: noop,
}

/** Head, scrollable body, and ruled footer bands inside a PaneGrid. */
export const Default: Story = {
    render: () => (
        <div style={{ height: "26rem", border: "1px solid var(--separator)" }}>
            <G.PaneGrid label="Chi tiết đơn hàng" areas={{ base: ["list", "main"], medium: ["list main"] }} columns={{ base: ["fill"], medium: ["list", "fill"] }} rows={{ base: ["auto", "auto"], medium: ["fill"] }}>
                <G.Pane area="list" label="Danh sách đơn">
                    <G.PaneSection as="header">
                        <G.PaneHeader title="Đơn hàng hôm nay" description="12 đơn chờ xác nhận" />
                    </G.PaneSection>
                    <G.PaneSection scroll={{ label: "Danh sách đơn hàng" }} gap="row">
                        <G.Text>Hakuen Matcha House — 20 hộp bột trà xanh</G.Text>
                        <G.Text>Tiệm Cà Phê Sáu — 15 kg hạt rang mộc</G.Text>
                        <G.Text>Bếp Nhà — 8 thùng sốt gia vị</G.Text>
                    </G.PaneSection>
                </G.Pane>
                <G.Pane area="main" label="Chi tiết">
                    <G.PaneSection as="header">
                        <G.PaneHeader title="Hakuen Matcha House" description="Mã đơn #DH-2048" />
                    </G.PaneSection>
                    <G.PaneSection scroll={{ label: "Nội dung đơn", align: "start" }} gap="section">
                        <G.Text>Giao trước 14:00 thứ Năm tại quận 1, TP. Hồ Chí Minh.</G.Text>
                        <G.Text tone="muted">Ghi chú: xuất hoá đơn VAT cho công ty.</G.Text>
                    </G.PaneSection>
                    <G.PaneSection as="footer" rule="start">
                        <G.Cluster gap="inline">
                            <G.Button variant="border" onPress={noop}>Từ chối</G.Button>
                            <G.Button variant="primary" onPress={noop}>Duyệt đơn</G.Button>
                        </G.Cluster>
                    </G.PaneSection>
                </G.Pane>
            </G.PaneGrid>
        </div>
    ),
}

/** Loading state propagates region busyness and skeletons to children inside the band. */
export const Loading: Story = {
    render: () => (
        <div style={{ height: "20rem", border: "1px solid var(--separator)" }}>
            <G.PaneGrid label="Chi tiết đang tải" areas={["main"]} columns={["fill"]}>
                <G.Pane area="main" label="Chi tiết">
                    <G.PaneSection isLoading gap="row">
                        <G.Heading level={3}>Hakuen Matcha House</G.Heading>
                        <G.Text>Đang tải thông tin giao hàng và lịch sử thanh toán.</G.Text>
                    </G.PaneSection>
                </G.Pane>
            </G.PaneGrid>
        </div>
    ),
}

/** Error state replaces the band's content in place with a retry action. */
export const ErrorState: Story = {
    render: () => (
        <div style={{ height: "20rem", border: "1px solid var(--separator)" }}>
            <G.PaneGrid label="Chi tiết lỗi" areas={["main"]} columns={["fill"]}>
                <G.Pane area="main" label="Chi tiết">
                    <G.PaneSection error={failure}>
                        <G.Text>Nội dung sẽ hiện ở đây sau khi tải xong.</G.Text>
                    </G.PaneSection>
                </G.Pane>
            </G.PaneGrid>
        </div>
    ),
}
