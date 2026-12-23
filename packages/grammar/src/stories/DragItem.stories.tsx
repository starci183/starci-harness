import type { Meta, StoryObj } from "@storybook/react-vite"
import { expect } from "storybook/test"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Navigation & Data/Drag item" }
export default meta
type Story = StoryObj

/** DragItem states: default, selected, toned, invalid, dashed placeholder, and disabled. */
export const States: Story = {
    render: () => (
        <Matrix>
            <State label="Default, selected, and tones" direction="column">
                <G.Stack gap="inline">
                    <G.DragItem body={<G.Text>Bước 1: Tiếp nhận yêu cầu từ Zalo OA</G.Text>} />
                    <G.DragItem body={<G.Text>Bước 2: Kiểm tra tồn kho chi nhánh</G.Text>} isSelected />
                    <G.DragItem body={<G.Text>Bước 3: Chờ quản lý xác nhận ưu đãi</G.Text>} tone="warning" />
                    <G.DragItem body={<G.Text>Bước 4: Đã hoàn tất gửi hóa đơn</G.Text>} tone="success" />
                </G.Stack>
            </State>
            <State label="Invalid, dashed, and disabled" direction="column">
                <G.Stack gap="inline">
                    <G.DragItem body={<G.Text>Bước lỗi: Thiếu khóa kết nối cổng thanh toán</G.Text>} isInvalid />
                    <G.DragItem body={<G.Text tone="muted">Thả bước mới vào vị trí này</G.Text>} isDashed />
                    <G.DragItem body={<G.Text tone="muted">Bước cố định không thể di chuyển</G.Text>} isDisabled />
                </G.Stack>
            </State>
        </Matrix>
    ),
    play: async ({ canvasElement }) => {
        const items = [...canvasElement.querySelectorAll<HTMLElement>(".starci-core-drag-item")]
        await expect(items).toHaveLength(7)
        for (const item of items) {
            const drawn = getComputedStyle(item)
            const tone = item.dataset.grammarDragTone ?? (item.dataset.grammarInvalid === "true" ? "danger" : "separator")
            const probe = item.appendChild(document.createElement("i"))
            probe.style.setProperty("color", `var(--${tone})`, "important")
            const color = getComputedStyle(probe).color
            probe.remove()
            // the leading edge says the tone, 4 wide, and the family's own line closes the other three sides
            await expect([drawn.borderInlineStartWidth, drawn.borderInlineStartColor]).toEqual(["4px", color])
            await expect(new Set([drawn.borderBlockStartWidth, drawn.borderBlockEndWidth, drawn.borderInlineEndWidth]).size).toBe(1)
            await expect(parseFloat(drawn.borderBlockStartWidth)).toBeGreaterThanOrEqual(1)
            await expect(drawn.borderBlockStartStyle).toBe(item.dataset.grammarDashed === "true" ? "dashed" : "solid")
            await expect(parseFloat(drawn.paddingInlineStart)).toBeGreaterThanOrEqual(8)
        }
    },
}
