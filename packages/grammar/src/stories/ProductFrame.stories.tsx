import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State, noop } from "./fixtures.js"

const meta: Meta = { title: "Frames/ProductFrame" }
export default meta
type Story = StoryObj

const FramedConsoleScreen = () => (
    <G.Page chrome="bleed" fill="container">
        <G.Stack gap="section">
            <G.Section
                title="Quy trình duyệt đề xuất mua hàng"
                action={<G.Badge tone="warning">Đang chờ duyệt</G.Badge>}
            >
                <G.Grid kind="cards" columns={3}>
                    <G.SurfaceCard>
                        <G.Stack gap="identity">
                            <G.Text role="caption" tone="muted">Đề xuất trong ngày</G.Text>
                            <G.Text role="figure">24</G.Text>
                        </G.Stack>
                    </G.SurfaceCard>
                    <G.SurfaceCard>
                        <G.Stack gap="identity">
                            <G.Text role="caption" tone="muted">Đã duyệt tự động</G.Text>
                            <G.Text role="figure">19</G.Text>
                        </G.Stack>
                    </G.SurfaceCard>
                    <G.SurfaceCard>
                        <G.Stack gap="identity">
                            <G.Text role="caption" tone="muted">Cần người xác nhận</G.Text>
                            <G.Text role="figure">5</G.Text>
                        </G.Stack>
                    </G.SurfaceCard>
                </G.Grid>
            </G.Section>
            <G.SurfaceCard>
                <G.Stack gap="row">
                    <G.Heading level={3}>Đơn nhập nguyên liệu tháng 12 - Chi nhánh Quận 3</G.Heading>
                    <G.Text tone="muted">
                        Tổng giá trị 48.500.000 VND vượt hạn mức tự duyệt 30.000.000 VND. Quản lý vận hành kiểm tra chứng từ trước khi phát hành đơn đặt hàng.
                    </G.Text>
                    <G.Cluster gap="inline">
                        <G.Button variant="primary" size="md" onPress={noop}>Duyệt đơn hàng</G.Button>
                        <G.Button variant="border" size="md" onPress={noop}>Yêu cầu bổ sung</G.Button>
                    </G.Cluster>
                </G.Stack>
            </G.SurfaceCard>
        </G.Stack>
    </G.Page>
)

/** Framed at its design viewport (1000x690) and scaled proportionally inside a narrower host (1240x855 in 640px). */
export const Default: Story = {
    render: () => (
        <Matrix maxWidth={1040}>
            <State label="Design size 1000 x 690 (1:1 when space allows)" direction="column">
                <G.ProductFrame width={1000} height={690} label="Console preview at 1000 by 690">
                    <FramedConsoleScreen />
                </G.ProductFrame>
            </State>
            <State label="Design size 1240 x 855 inside a 640px host (auto-scaled)" direction="column">
                <div style={{ width: 640, maxWidth: "100%" }}>
                    <G.ProductFrame width={1240} height={855} label="Scaled console preview">
                        <FramedConsoleScreen />
                    </G.ProductFrame>
                </div>
            </State>
        </Matrix>
    ),
}

/** Optional window bar (title and actions) and footer band around the scaled viewport. */
export const WithChromeAndFooter: Story = {
    render: () => (
        <Matrix maxWidth={960}>
            <State label="Title bar, trailing action and footer line" direction="column">
                <G.ProductFrame
                    width={1000}
                    height={620}
                    label="Interactive console window"
                    title="app.nivo.vn - Quy trình duyệt đề xuất mua hàng cho chuỗi cửa hàng bán lẻ"
                    actions={<G.Button variant="border" size="md" onPress={noop}>Chạy lại</G.Button>}
                    footer={<G.Text role="caption" tone="muted">Bước 2 trong 3: Đang chờ quản lý vận hành xác nhận</G.Text>}
                >
                    <FramedConsoleScreen />
                </G.ProductFrame>
            </State>
        </Matrix>
    ),
}

/** In a 360px phone-width host, a 1000x690 screen scales down proportionally while preserving aspect ratio and clipping. */
export const NarrowContainer: Story = {
    render: () => (
        <Matrix maxWidth={420}>
            <State label="1000 x 690 inside a 360px phone container" direction="column">
                <div style={{ width: 360 }}>
                    <G.ProductFrame width={1000} height={690} label="Phone-width scaled product screen">
                        <FramedConsoleScreen />
                    </G.ProductFrame>
                </div>
            </State>
        </Matrix>
    ),
    play: async ({ canvasElement }) => {
        const frame = canvasElement.querySelector<HTMLElement>('[data-component="ProductFrame"]')
        const viewport = canvasElement.querySelector<HTMLElement>('[data-grammar-product-frame-viewport="true"]')
        const stage = canvasElement.querySelector<HTMLElement>('[data-grammar-product-frame-stage="true"]')
        if (frame === null || viewport === null || stage === null) {
            throw new Error("ProductFrame must render frame, viewport and stage elements")
        }
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        const frameRect = frame.getBoundingClientRect()
        const viewportRect = viewport.getBoundingClientRect()
        if (frameRect.width > 362) {
            throw new Error(`Expected ProductFrame width <= 362px in 360px host, got ${String(frameRect.width)}px`)
        }
        const expectedHeight = viewportRect.width * (690 / 1000)
        if (Math.abs(viewportRect.height - expectedHeight) > 2) {
            throw new Error(`Expected viewport height ~${String(expectedHeight)}px, got ${String(viewportRect.height)}px`)
        }
        if (frame.getAttribute("data-grammar-product-frame-scaled") !== "true") {
            throw new Error("Expected data-grammar-product-frame-scaled to be true in a 360px host")
        }
        if (getComputedStyle(frame).overflow !== "hidden") {
            throw new Error(`Expected ProductFrame overflow hidden, got ${getComputedStyle(frame).overflow}`)
        }
    },
}

/** Composed beside a SurfaceCard and inside a Section: ProductFrame isolates its inner surface nesting context. */
export const BesideNeighbours: Story = {
    render: () => (
        <Matrix maxWidth={1040}>
            <G.Section title="Theo dõi tiến độ theo vai trò">
                <G.Grid
                    kind="main-rail"
                    primary={
                        <G.ProductFrame
                            width={1000}
                            height={690}
                            title="app.nivo.vn - Bảng điều phối vận hành"
                            label="Operations console preview"
                        >
                            <FramedConsoleScreen />
                        </G.ProductFrame>
                    }
                    rail={
                        <G.SurfaceCard>
                            <G.Stack gap="row">
                                <G.Heading level={3}>Trước và sau khi chuẩn hoá</G.Heading>
                                <G.Text tone="muted">
                                    Mọi bước duyệt đơn nằm trong một luồng thống nhất, không thất lạc tin nhắn giữa các nhóm chat.
                                </G.Text>
                                <G.Cluster gap="inline">
                                    <G.Badge tone="success">Đúng hạn 98%</G.Badge>
                                    <G.Badge tone="neutral">3 chi nhánh</G.Badge>
                                </G.Cluster>
                            </G.Stack>
                        </G.SurfaceCard>
                    }
                />
            </G.Section>
        </Matrix>
    ),
}

/** Foreign theme: HeroUI tokens alone repaint the frame edge, chrome and inner screen with no component override. */
export const ForeignTheme: Story = {
    render: () => (
        <G.BrandTheme accent="#0f766e" scope="subtree">
            <Matrix maxWidth={760}>
                <State label="Unrelated teal brand accent via BrandTheme" direction="column">
                    <G.ProductFrame
                        width={1000}
                        height={690}
                        title="console.example.com - Dispatch queue"
                        actions={<G.Badge tone="accent">Live</G.Badge>}
                        label="Foreign theme product frame"
                    >
                        <FramedConsoleScreen />
                    </G.ProductFrame>
                </State>
            </Matrix>
        </G.BrandTheme>
    ),
}
