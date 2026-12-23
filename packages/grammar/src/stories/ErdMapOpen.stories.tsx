import type { Meta, StoryObj } from "@storybook/react-vite"
import { ErdMap, type ErdEntity, type ErdRelation } from "../core/ext/graph/index.js"

const meta: Meta = { title: "Graph/ErdMap open", parameters: { layout: "padded" } }
export default meta
type Story = StoryObj

const names = ["Khách", "Đơn hàng", "Dòng đơn", "Sản phẩm", "Danh mục", "Lịch hẹn", "Dịch vụ", "Nhân viên"]
const entities: readonly ErdEntity[] = names.map((label, index) => ({
    id: label,
    label,
    count: `${String(index + 1)}20 bản ghi`,
    fields: ["Tên", "Ngày tạo", "Giá trị", "Liên kết", "Ghi chú"].map((field) => ({ id: field, label: field, type: "Văn bản" })),
}))
const link = (source: string, target: string): ErdRelation => ({ source, field: "Liên kết", target })
const relations: readonly ErdRelation[] = [link("Đơn hàng", "Khách"), link("Dòng đơn", "Đơn hàng"), link("Sản phẩm", "Danh mục"), link("Lịch hẹn", "Khách"), link("Dịch vụ", "Lịch hẹn"), link("Nhân viên", "Dịch vụ")]

const until = async <T,>(read: () => T | null | undefined): Promise<T> => {
    for (let turn = 0; turn < 100; turn += 1) {
        const found = read()
        if (found !== null && found !== undefined) return found
        await new Promise((resolve) => setTimeout(resolve, 50))
    }
    throw new Error("The map was not drawn")
}

/** A map larger than its frame opens on its start with its smallest words at 12px (a phone: never under 0.85); a small one stands whole in the middle. */
export const LargeAndSmall: Story = {
    render: () => (
        <>
            <div data-map="large" style={{ height: 600 }}><ErdMap label="Sơ đồ lớn" entities={entities} relations={relations} /></div>
            <div data-map="small" style={{ height: 600 }}><ErdMap label="Sơ đồ nhỏ" entities={entities.slice(0, 1)} relations={[]} /></div>
        </>
    ),
    play: async ({ canvasElement }) => {
        const isPhone = window.innerWidth < 480
        for (const id of ["large", "small"]) {
            const host = await until(() => canvasElement.querySelector<HTMLElement>(`[data-map="${id}"]`))
            await until(() => host.querySelector(".react-flow__node"))
            await new Promise((resolve) => setTimeout(resolve, 300))
            const frame = host.getBoundingClientRect()
            const viewport = await until(() => host.querySelector<HTMLElement>(".react-flow__viewport"))
            const zoom = new DOMMatrix(getComputedStyle(viewport).transform).a
            const nodes = [...host.querySelectorAll<HTMLElement>(".react-flow__node")]
            const type = await until(() => host.querySelector<HTMLElement>(".starci-erd-type *"))
            const drawn = parseFloat(getComputedStyle(type).fontSize) * zoom
            if (drawn < (isPhone ? 10 : 11.9)) throw new Error(`${id}: the field types are drawn at ${drawn.toFixed(1)}px`)
            const boxes = nodes.map((node) => node.getBoundingClientRect())
            const left = Math.min(...boxes.map((box) => box.left)) - frame.left
            const top = Math.min(...boxes.map((box) => box.top)) - frame.top
            if (left < 0 || top < 0) throw new Error(`${id}: the start of the map is cut (${left.toFixed(0)}, ${top.toFixed(0)})`)
            const right = frame.right - Math.max(...boxes.map((box) => box.right))
            if (id === "small" && !isPhone && Math.abs(left - right) > 2) throw new Error(`small: not in the middle (${left.toFixed(0)}, ${right.toFixed(0)})`)
            if (id === "large" && !isPhone && right > 0 && frame.bottom - Math.max(...boxes.map((box) => box.bottom)) > 0) throw new Error("large: the sample fits its frame, so it proves nothing")
        }
    },
}
