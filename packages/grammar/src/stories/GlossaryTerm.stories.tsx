import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Leaves/Glossary term" }
export default meta
type Story = StoryObj

/** GlossaryTerm inline inside prose, explaining domain terms on hover or focus. */
export const States: Story = {
    render: () => (
        <Matrix maxWidth={520}>
            <State label="Inline in prose" direction="column">
                <G.Text>
                    Mỗi lệnh thanh toán mang một{" "}
                    <G.GlossaryTerm definition="Khóa duy nhất gắn theo từng yêu cầu để hệ thống không bao giờ trừ tiền hai lần khi mạng gửi lại.">
                        idempotency key
                    </G.GlossaryTerm>{" "}
                    trước khi chuyển sang{" "}
                    <G.GlossaryTerm definition="Kho lưu trữ sự kiện kế toán chỉ ghi nối tiếp, không sửa đè các bút toán đã chốt.">
                        sổ cái bất biến
                    </G.GlossaryTerm>
                    .
                </G.Text>
            </State>
        </Matrix>
    ),
}
