import { useState } from "react"
import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

/**
 * LAYER STACK (0.64.112, A21): the layers of a system as stacked slabs in one picture. `spread` opens them, `activeId` singles one out while the others fade;
 * spread with none singled out, a beam joins them. The `ScrollStage` story maps a five-step scroll story onto it (packed, each layer explained, then joined).
 * Each story draws every state side by side so the DNA check sees all of them.
 */
const meta: Meta = { title: "Marketing/LayerStack" }
export default meta

const slab = (fill: string, edge: string): string =>
    `data:image/svg+xml;utf8,${encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 300"><polygon points="260,20 500,140 260,260 20,140" fill="${fill}" stroke="${edge}" stroke-width="4"/><polygon points="20,140 260,260 260,290 20,170" fill="${edge}"/><polygon points="500,140 260,260 260,290 500,170" fill="${edge}" opacity="0.7"/></svg>`,
    )}`

const LAYERS: readonly [G.LayerStackLayer, G.LayerStackLayer, G.LayerStackLayer] = [
    { id: "business", src: slab("#fde2e4", "#e11d48") },
    { id: "flows", src: slab("#e0f2fe", "#0284c7") },
    { id: "engine", src: slab("#f1f5f9", "#475569") },
]

const LABEL = "NIVO OS: your business on top, the flows in the middle, the engine underneath"

type Args = { readonly spread: number; readonly activeId: string }

/** The args' state, then packed, spread and joined, and each layer singled out. */
export const States: StoryObj<Args> = {
    args: { spread: 1, activeId: "flows" },
    argTypes: {
        spread: { control: { type: "range", min: 0, max: 1, step: 0.05 } },
        activeId: { control: "inline-radio", options: ["none", "business", "flows", "engine"] },
    },
    render: (args) => (
        <Matrix maxWidth={1100}>
            <G.Grid kind="cards" columns={3}>
                <State label={`Spread ${String(args.spread)}, ${args.activeId}`} direction="column">
                    <G.LayerStack label={LABEL} layers={LAYERS} spread={args.spread} {...(args.activeId === "none" ? {} : { activeId: args.activeId })} />
                </State>
                <State label="Packed" direction="column">
                    <G.LayerStack label={LABEL} layers={LAYERS} spread={0} />
                </State>
                <State label="Spread and joined by the beam" direction="column">
                    <G.LayerStack label={LABEL} layers={LAYERS} />
                </State>
                <State label="The business layer explained" direction="column">
                    <G.LayerStack label={LABEL} layers={LAYERS} activeId="business" />
                </State>
                <State label="The engine explained" direction="column">
                    <G.LayerStack label={LABEL} layers={LAYERS} activeId="engine" />
                </State>
                <State label="Loading: the stack's box, one shimmer" direction="column">
                    <G.LayerStack label={LABEL} layers={LAYERS} isLoading />
                </State>
                <State label="Two layers" direction="column">
                    <G.LayerStack label="Two layers" layers={[LAYERS[0], LAYERS[2]]} spread={0.5} />
                </State>
            </G.Grid>
        </Matrix>
    ),
}

const STEPS = [
    { title: "Một hệ điều hành cho cả doanh nghiệp", text: "Ba lớp chồng lên nhau, mỗi lớp một việc." },
    { title: "Lớp kinh doanh", text: "Khách, đơn, tiền: những gì chủ doanh nghiệp nhìn thấy mỗi ngày." },
    { title: "Lớp quy trình", text: "Việc chạy tự động, chờ duyệt khi cần người quyết." },
    { title: "Lớp động cơ", text: "Dữ liệu, quyền và lịch sử nằm chung một chỗ." },
    { title: "Ba lớp nối liền", text: "Một thay đổi ở trên chạy xuống tới dưới, không ai phải chép tay." },
] as const

/** Step 0 packed, steps 1 to 3 explain one layer each from the top, step 4 joins them. */
const stackOf = (step: number): { readonly spread: number; readonly activeId?: string } => {
    if (step <= 0) return { spread: 0 }
    const layer = LAYERS[step - 1]
    return step <= 3 && layer !== undefined ? { spread: 1, activeId: layer.id } : { spread: 1 }
}

const Story = () => {
    const [step, setStep] = useState(0)
    const current = STEPS[step] ?? STEPS[0]
    const stack = stackOf(step)
    return (
        <G.ScrollStage steps={STEPS.length} label="NIVO OS in five steps" step={step} onStepChange={setStep}>
            <G.Grid
                kind="pair"
                relation="narrative-media"
                leading={
                    <G.Stack gap="row">
                        <G.Heading level={3}>{current.title}</G.Heading>
                        <G.Text tone="muted">{current.text}</G.Text>
                    </G.Stack>
                }
                trailing={<G.LayerStack label={LABEL} layers={LAYERS} spread={stack.spread} {...(stack.activeId === undefined ? {} : { activeId: stack.activeId })} />}
            />
        </G.ScrollStage>
    )
}

/** Driven by a ScrollStage: scroll to move from packed through each layer to the joined stack. */
export const InScrollStage: StoryObj = {
    render: () => (
        <Matrix>
            <Story />
        </Matrix>
    ),
}
