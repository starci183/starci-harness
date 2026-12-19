import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Frames/Horizontal scroll region" }
export default meta
type Story = StoryObj

const ITEMS = [
    "Tiếp nhận Zalo",
    "Kiểm tra tồn kho",
    "Lập báo giá",
    "Chờ phê duyệt",
    "Xuất hóa đơn",
    "Bàn giao vận chuyển",
    "Đối soát công nợ",
    "Lưu trữ hồ sơ",
] as const

/** HorizontalScrollRegion with fade edges, optional scroll carets, and keyboard focusability. */
export const States: Story = {
    render: () => (
        <Matrix maxWidth={420}>
            <State label="With scroll carets" direction="column">
                <G.HorizontalScrollRegion
                    aria-label="Các bước quy trình"
                    carets
                    scrollPreviousLabel="Cuộn về trước"
                    scrollNextLabel="Cuộn về sau"
                    isFocusable
                >
                    <G.Cluster gap="inline" wrap={false}>
                        {ITEMS.map((item) => (
                            <G.Badge key={item}>{item}</G.Badge>
                        ))}
                    </G.Cluster>
                </G.HorizontalScrollRegion>
            </State>
            <State label="Hidden scrollbar" direction="column">
                <G.HorizontalScrollRegion aria-label="Danh sách thẻ" hideScrollBar>
                    <G.Cluster gap="inline" wrap={false}>
                        {ITEMS.map((item) => (
                            <G.Button key={item} variant="border">
                                {item}
                            </G.Button>
                        ))}
                    </G.Cluster>
                </G.HorizontalScrollRegion>
            </State>
        </Matrix>
    ),
}
