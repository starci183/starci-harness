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

const ARTICLE = [
    { id: "toc-responsive-scope", label: "Phạm vi áp dụng", text: "Chính sách này áp dụng cho mọi tài khoản, kể cả tài khoản dùng thử và tài khoản của nhân viên được mời vào không gian làm việc." },
    { id: "toc-responsive-data", label: "Dữ liệu chúng tôi thu thập", text: "Tên, số điện thoại, địa chỉ thư và lịch sử trao đổi với khách hàng mà bạn kết nối vào hệ thống, cùng nhật ký đăng nhập của từng thiết bị." },
    { id: "toc-responsive-use", label: "Cách dữ liệu được dùng", text: "Dữ liệu chỉ dùng để chạy các quy trình bạn đã bật, gửi thông báo bạn yêu cầu và giữ tài khoản an toàn; không bán cho bên thứ ba." },
    { id: "toc-responsive-rights", label: "Quyền của bạn", text: "Bạn có thể xem, tải về hoặc xoá dữ liệu của mình bất cứ lúc nào trong phần cài đặt, hoặc gửi yêu cầu cho bộ phận hỗ trợ." },
] as const

/**
 * The responsive outline (0.64.112): a `rail` TableOfContents in the rail of `Grid kind="main-rail"`. At 1920 it is the rail beside the text;
 * at 390 the layout collapses and the same outline is the sticky contents bar leading the column, naming the section in view.
 */
export const ResponsiveInMainRail: Story = {
    render: () => (
        <G.Grid
            kind="main-rail"
            railLabel="Mục lục"
            collapsedOrder="rail-first"
            isRailSticky
            primary={
                <G.Stack gap="section">
                    {ARTICLE.map((part) => (
                        <G.Section key={part.id} id={part.id} title={part.label}>
                            <G.Text>{part.text}</G.Text>
                            <G.Text>{part.text}</G.Text>
                        </G.Section>
                    ))}
                </G.Stack>
            }
            rail={
                <G.TableOfContents
                    title="Trong tài liệu này"
                    items={ARTICLE.map((part) => ({ id: part.id, label: part.label }))}
                    activeId="toc-responsive-data"
                    onActiveChange={noop}
                    footer={<G.Text role="caption">Cập nhật ngày 20 tháng 12 năm 2026</G.Text>}
                />
            }
        />
    ),
}
