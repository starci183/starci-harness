import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Compositions/Disclosure list" }
export default meta
type Story = StoryObj

const FAQ_ITEMS = [
    {
        id: "billing",
        title: "Chu kỳ đối soát hóa đơn diễn ra khi nào?",
        body: <G.Text>Hệ thống tổng hợp lượt chạy vào ngày mùng 1 hằng tháng và gửi bảng kê chi tiết qua email kế toán.</G.Text>,
        defaultExpanded: true,
    },
    {
        id: "approval",
        title: "Ai có quyền phê duyệt hoàn tiền trên 5 triệu đồng?",
        body: <G.Text>Chỉ quản lý vận hành hoặc chủ sở hữu không gian làm việc mới có thể bấm phê duyệt cho mức hoàn tiền này.</G.Text>,
    },
    {
        id: "export",
        title: "Dữ liệu nhật ký chạy được lưu trong bao lâu?",
        body: <G.Text>Toàn bộ nhật ký chạy và chữ ký phê duyệt được lưu tối thiểu 24 tháng và có thể xuất định dạng CSV.</G.Text>,
    },
] as const

/** DisclosureList inside a Section with default expanded and collapsed items. */
export const States: Story = {
    render: () => (
        <Matrix>
            <State label="Disclosure list in a Section" direction="column">
                <G.Section title="Câu hỏi vận hành thường gặp">
                    <G.DisclosureList label="Câu hỏi vận hành" items={FAQ_ITEMS} />
                </G.Section>
            </State>
        </Matrix>
    ),
}
