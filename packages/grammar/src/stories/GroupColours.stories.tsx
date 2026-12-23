import type { Meta, StoryObj } from "@storybook/react-vite"
import { KnowledgeMap, type KnowledgeCluster, type KnowledgeItem } from "../core/ext/graph/index.js"
import { DonutChart } from "../core/ext/recharts/index.js"

/** The one categorical set (`--group-1` to `--group-5`) on its two users: a map of ten topics and a donut of five parts and the rest. */
const meta: Meta = { title: "Navigation & Data/Group colours", parameters: { layout: "padded" } }
export default meta
type Story = StoryObj

const names = ["Bảng giá", "Giao hàng", "Đặt lịch", "Đổi trả", "Khuyến mãi", "Bảo hành", "Tuyển dụng", "Chi nhánh", "Đối tác", "Sự kiện", "Khác"]
const clusters: readonly KnowledgeCluster[] = names.map((name, index) => ({ id: String(index), name }))
const items: readonly KnowledgeItem[] = clusters.flatMap((cluster, index) => {
    const x = (index % 4) / 4
    const y = Math.floor(index / 4) / 3
    return [
        { id: `${cluster.id}-d`, name: `Tài liệu ${cluster.name}`, kind: "document" as const, clusterId: cluster.id, weight: 20, place: { x, y } },
        { id: `${cluster.id}-f`, name: `Điều biết ${cluster.name}`, kind: "fact" as const, clusterId: cluster.id, weight: 12, sourceId: `${cluster.id}-d`, place: { x: x + 0.05, y: y + 0.05 } },
    ]
})

type Lab = readonly [number, number, number]
/** A CSS colour as OKLab x100, read from the pixel it paints. */
const labOf = (context: CanvasRenderingContext2D, colour: string): Lab => {
    context.fillStyle = colour
    context.fillRect(0, 0, 1, 1)
    const [r = 0, g = 0, b = 0] = [...context.getImageData(0, 0, 1, 1).data].map((channel) => {
        const c = channel / 255
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    return [100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s), 100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s), 100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s)]
}
const apart = (a: Lab, b: Lab): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** Ten topics and the rest: five hues, the same five striped in dashed regions, then muted. No pair of hues, and no hue and state, is close. */
export const MapAndDonut: Story = {
    render: () => (
        <>
            <div style={{ display: "flex", flexDirection: "column", blockSize: 640 }}>
                <KnowledgeMap label="Bản đồ chủ đề" clusters={clusters} items={items} zoomLabels={{ zoomIn: "Phóng to", zoomOut: "Thu nhỏ", fit: "Vừa khung" }} />
            </div>
            <DonutChart ariaLabel="Theo chủ đề" emptyLabel="Chưa có" otherLabel="Khác" data={names.slice(0, 7).map((label, index) => ({ label, value: 20 - index }))} />
        </>
    ),
    play: async ({ canvasElement }) => {
        let regions: HTMLElement[] = []
        for (let turn = 0; turn < 100 && regions.length < names.length; turn += 1) {
            await new Promise((resolve) => setTimeout(resolve, 50))
            regions = [...canvasElement.querySelectorAll<HTMLElement>(".starci-knowledge-region")]
        }
        if (regions.length !== names.length) throw new Error(`Expected ${String(names.length)} regions, got ${String(regions.length)}`)
        const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
        if (context === null) throw new Error("No canvas to read colours with")
        const mark = (index: number, kind: string): CSSStyleDeclaration => {
            const found = canvasElement.querySelector(`.starci-knowledge-bubble[data-id="${String(index)}-${kind}"]`)
            if (found === null) throw new Error(`Topic ${String(index)} has no ${kind}`)
            return getComputedStyle(found)
        }
        const inks = names.map((_, index) => labOf(context, mark(index, "f").borderTopColor))
        const root = getComputedStyle(regions[0] ?? canvasElement)
        const hues = inks.slice(0, 5)
        hues.forEach((ink, index) => {
            hues.slice(index + 1).forEach((other, step) => {
                if (apart(ink, other) < 15) throw new Error(`Groups ${String(index + 1)} and ${String(index + step + 2)} are ${apart(ink, other).toFixed(1)} apart`)
            })
            for (const state of ["danger", "warning", "success", "info"]) {
                const distance = apart(ink, labOf(context, root.getPropertyValue(`--${state}`)))
                if (distance < 12) throw new Error(`Group ${String(index + 1)} is ${distance.toFixed(1)} from ${state}`)
            }
            const again = inks[index + 5]
            if (again === undefined || apart(ink, again) > 0.5) throw new Error(`Group ${String(index + 6)} is not the hue of group ${String(index + 1)}`)
            for (const kind of ["d", "f"]) {
                if (mark(index, kind).backgroundImage !== "none") throw new Error(`Group ${String(index + 1)} is striped`)
                if (!mark(index + 5, kind).backgroundImage.includes("gradient")) throw new Error(`Group ${String(index + 6)} has no second mark`)
            }
        })
        regions.forEach((region) => {
            const index = Number(region.dataset.cluster)
            const wanted = index >= 5 && index < 10 ? "dashed" : "solid"
            if (getComputedStyle(region).borderTopStyle !== wanted) throw new Error(`Region ${String(index + 1)} is not ${wanted}`)
        })
        if (regions.find((region) => region.dataset.cluster === "10")?.dataset.tone !== "muted") throw new Error("The rest is not muted")
        const parts = [...canvasElement.querySelectorAll<SVGPathElement>('[data-component="DonutChart"] .recharts-sector')].map((part) => labOf(context, getComputedStyle(part).fill))
        if (parts.length !== 6) throw new Error(`Expected 6 donut parts, got ${String(parts.length)}`)
        hues.forEach((ink, index) => {
            const part = parts[index]
            if (part === undefined || apart(ink, part) > 0.5) throw new Error(`Donut part ${String(index + 1)} is not group ${String(index + 1)}`)
        })
    },
}
