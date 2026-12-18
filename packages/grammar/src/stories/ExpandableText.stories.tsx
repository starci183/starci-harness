import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Leaves/Expandable text" }
export default meta
type Story = StoryObj

const LONG_NOTE =
    "Bản cập nhật quy trình đối soát tháng 11 hợp nhất toàn bộ hóa đơn từ Zalo OA, cửa hàng trực tuyến và kênh bán sỉ vào một bảng kê duy nhất. Khi đơn hàng có chênh lệch trên 500.000 đ, trợ lý tự động giữ lại ở hàng đợi chờ quản lý chi nhánh kiểm tra chứng từ trước khi hạch toán vào sổ cuối ngày."

/** ExpandableText with long Vietnamese body copy and muted tone. */
export const States: Story = {
    render: () => (
        <Matrix maxWidth={420}>
            <State label="Default body copy" direction="column">
                <G.ExpandableText text={LONG_NOTE} moreLabel="Xem thêm" lessLabel="Thu gọn" />
            </State>
            <State label="Muted supporting copy" direction="column">
                <G.ExpandableText text={LONG_NOTE} moreLabel="Đọc toàn bộ" lessLabel="Ẩn bớt" tone="muted" />
            </State>
        </Matrix>
    ),
}
