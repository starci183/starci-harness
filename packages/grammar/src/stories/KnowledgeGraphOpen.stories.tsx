import { useEffect, useState } from "react"
import type { Meta, StoryObj } from "@storybook/react-vite"
import { KnowledgeGraph, type KnowledgeGraphNode } from "../core/ext/graph/index.js"
import { GRAPH_LABELS } from "./vaultFixtures.js"

const meta: Meta = { title: "Vault/Knowledge graph open", parameters: { layout: "padded" } }
export default meta
type Story = StoryObj

const at = (id: string, label: string, x: number, y: number, isCurrent = false): KnowledgeGraphNode => ({ id, kind: "note", label, x, y, width: 140, height: 40, isCurrent })
const nodes = [at("a", "Bảng giá dịch vụ", 300, 200, true), at("b", "Chính sách đổi lịch", 80, 80), at("c", "Hỏi đáp chăm sóc da", 540, 90), at("d", "Quy trình đón khách", 120, 340), at("e", "Lịch làm việc", 520, 330)]
const edges = ["b", "c", "d", "e"].map((target) => ({ source: "a", target }))

/** Its host gets its height after the first paint, as a pane that fills a page does. */
const LateHeight = () => {
    const [height, setHeight] = useState<number | undefined>(undefined)
    useEffect(() => {
        const timer = setTimeout(() => setHeight(800), 400)
        return () => clearTimeout(timer)
    }, [])
    return (
        <div data-late={height === undefined ? "waiting" : "tall"} style={height === undefined ? {} : { height }}>
            <KnowledgeGraph nodes={nodes} edges={edges} bounds={{ left: 0, top: 0, width: 700, height: 420 }} labels={GRAPH_LABELS} />
        </div>
    )
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms) })

/** The graph stands whole in the middle of the pane at its final height; once the reader zooms, a new size leaves their view alone. */
export const LatePaneHeight: Story = {
    render: () => <LateHeight />,
    play: async ({ canvasElement }) => {
        for (let turn = 0; turn < 100 && canvasElement.querySelector('[data-late="tall"] .react-flow__node') === null; turn += 1) await wait(50)
        await wait(300)
        const host = canvasElement.querySelector<HTMLElement>('[data-late="tall"]')
        const canvas = host?.querySelector<HTMLElement>(".react-flow")
        const viewport = host?.querySelector<HTMLElement>(".react-flow__viewport")
        if (host === null || canvas == null || viewport == null) throw new Error("The graph was not drawn")
        const isPhone = window.innerWidth < 480
        const frame = canvas.getBoundingClientRect()
        if (frame.height < 700) throw new Error(`The pane is ${frame.height.toFixed(0)}px tall, so the story proves nothing`)
        const boxes = [...host.querySelectorAll(".react-flow__node")].map((node) => node.getBoundingClientRect())
        const gap = {
            left: Math.min(...boxes.map((box) => box.left)) - frame.left,
            right: frame.right - Math.max(...boxes.map((box) => box.right)),
            top: Math.min(...boxes.map((box) => box.top)) - frame.top,
            bottom: frame.bottom - Math.max(...boxes.map((box) => box.bottom)),
        }
        if (Math.min(gap.left, gap.right, gap.top, gap.bottom) < 0) throw new Error(`The graph is cut: ${JSON.stringify(gap)}`)
        if (Math.abs(gap.left - gap.right) > 2) throw new Error(`Not centred across: ${gap.left.toFixed(0)} and ${gap.right.toFixed(0)}`)
        // A phone keeps the room of its zoom buttons along the top.
        if (!isPhone && Math.abs(gap.top - gap.bottom) > 2) throw new Error(`Not centred down: ${gap.top.toFixed(0)} and ${gap.bottom.toFixed(0)}`)
        host.querySelector<HTMLElement>(".starci-graph-zoom button")?.click()
        await wait(400)
        const mine = viewport.style.transform
        host.style.height = "700px"
        await wait(300)
        if (viewport.style.transform !== mine) throw new Error("A new pane size moved the reader's own view")
        host.style.height = "800px"
    },
}
