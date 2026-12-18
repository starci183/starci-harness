import type { Meta, StoryObj } from "@storybook/react-vite"
import "../core/ext/demo/styles.css"
import {
    DemoStage,
    DemoStageBeam,
    DemoStagePointer,
    DemoStageScene,
    DemoStageSpotlight,
    DemoStageToast,
} from "../core/ext/demo/index.js"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Extensions/DemoStage" }
export default meta
type Story = StoryObj

/** Full choreography: active scene, inactive cross-fade scene, connector beam, spotlight, pressed pointer and confirmation toast. */
export const FullChoreography: Story = {
    render: () => (
        <Matrix maxWidth={960}>
            <DemoStage width={880} height={420} label="Automated approval walkthrough">
                <DemoStageScene presence={0} motion="fade" isActive={false}>
                    <G.SurfaceCard>
                        <G.Heading level={3}>Previous scene</G.Heading>
                        <G.Text>Hidden from assistive technology while the active scene runs.</G.Text>
                    </G.SurfaceCard>
                </DemoStageScene>
                <DemoStageScene presence={1} motion="rise" isActive>
                    <G.Inset>
                        <G.Grid kind="cards" columns={2}>
                            <G.SurfaceCard>
                                <G.Stack gap="row">
                                    <G.Badge tone="neutral">Step 2</G.Badge>
                                    <G.Heading level={3}>Draft refund quote</G.Heading>
                                    <G.Text>Prepared 450,000 VND adjustment for order #NV-2041.</G.Text>
                                </G.Stack>
                            </G.SurfaceCard>
                            <G.SurfaceCard>
                                <G.Stack gap="row">
                                    <G.Badge tone="success">Ready for approval</G.Badge>
                                    <G.Heading level={3}>Owner confirmation</G.Heading>
                                    <G.Text>Waiting for one-click sign-off before sending to the customer.</G.Text>
                                </G.Stack>
                            </G.SurfaceCard>
                        </G.Grid>
                    </G.Inset>
                </DemoStageScene>
                <DemoStageBeam
                    from={{ x: 380, y: 140 }}
                    to={{ x: 500, y: 140 }}
                    stageWidth={880}
                    stageHeight={420}
                    progress={0.65}
                    arrivalProgress={0.35}
                />
                <DemoStageSpotlight
                    target={{ x: 460, y: 40, width: 380, height: 180 }}
                    progress={0.9}
                    isCelebrating
                />
                <DemoStagePointer
                    target={{ x: 620, y: 150 }}
                    progress={1}
                    isPressed
                    pressProgress={0.4}
                    isConfirmed
                />
                <DemoStageToast
                    message="Refund approved and sent to customer"
                    progress={1}
                    tone="success"
                />
            </DemoStage>
        </Matrix>
    ),
    play: async ({ canvasElement }) => {
        const stage = canvasElement.querySelector<HTMLElement>('[data-component="DemoStage"]')
        if (stage === null) throw new Error("DemoStage must render")
        if (stage.dataset.tier !== "frame") throw new Error(`Expected data-tier="frame", got ${String(stage.dataset.tier)}`)
        if (stage.getAttribute("role") !== "region") throw new Error("DemoStage must have role=\"region\"")

        const inactiveScene = stage.querySelector<HTMLElement>('[data-component="DemoStageScene"][data-active="false"]')
        if (inactiveScene === null || inactiveScene.getAttribute("aria-hidden") !== "true") {
            throw new Error("Inactive DemoStageScene must be aria-hidden")
        }

        const spotlight = stage.querySelector<HTMLElement>('[data-component="DemoStageSpotlight"]')
        if (spotlight === null || spotlight.getAttribute("aria-hidden") !== "true") {
            throw new Error("DemoStageSpotlight must render aria-hidden")
        }

        const pointer = stage.querySelector<HTMLElement>('[data-component="DemoStagePointer"]')
        if (pointer === null || pointer.dataset.grammarDemoStagePressed !== "true") {
            throw new Error("DemoStagePointer must stamp pressed state")
        }

        const beam = stage.querySelector<SVGElement>('[data-component="DemoStageBeam"]')
        if (beam === null || beam.getAttribute("aria-hidden") !== "true") {
            throw new Error("DemoStageBeam must render aria-hidden SVG")
        }

        const toast = stage.querySelector<HTMLElement>('[data-component="DemoStageToast"]')
        if (toast === null || toast.getAttribute("role") !== "status") {
            throw new Error("DemoStageToast must have role=\"status\"")
        }
    },
}

/** Camera framing and ambient float scene (float animation stops automatically under reduced motion). */
export const AmbientFloatAndCamera: Story = {
    render: () => (
        <Matrix maxWidth={960}>
            <State label="Zoomed camera focus with ambient float" direction="column">
                <DemoStage
                    width={640}
                    height={300}
                    label="Focused workspace preview"
                    camera={{ x: 320, y: 150, zoom: 1.08 }}
                >
                    <DemoStageScene motion="float">
                        <G.Inset>
                            <G.SurfaceCard>
                                <G.Stack gap="row">
                                    <G.Heading level={3}>Live team inbox</G.Heading>
                                    <G.Text>Three priority bookings awaiting confirmation from the front desk.</G.Text>
                                </G.Stack>
                            </G.SurfaceCard>
                        </G.Inset>
                    </DemoStageScene>
                </DemoStage>
            </State>
        </Matrix>
    ),
}

/** Stage toast tones and zero-progress overlays (progress=0 mounts nothing). */
export const ToastTonesAndHiddenOverlays: Story = {
    render: () => (
        <Matrix maxWidth={960}>
            <State label="Neutral, success and info stage toasts" direction="column">
                <DemoStage width={760} height={220} label="Stage toast tones">
                    <DemoStageSpotlight target={{ x: 20, y: 20, width: 100, height: 40 }} progress={0} />
                    <DemoStagePointer target={{ x: 50, y: 50 }} progress={0} />
                    <DemoStageBeam from={{ x: 10, y: 10 }} to={{ x: 200, y: 100 }} stageWidth={760} stageHeight={220} progress={0} />
                    <DemoStageToast message="Hidden at zero progress" progress={0} />
                    <DemoStageToast message="Syncing workspace rules" progress={1} x={150} tone="neutral" />
                    <DemoStageToast message="Proposal approved" progress={1} x={390} tone="success" />
                    <DemoStageToast message="Waiting on reply" progress={1} x={610} tone="info" />
                </DemoStage>
            </State>
        </Matrix>
    ),
    play: async ({ canvasElement }) => {
        const stage = canvasElement.querySelector<HTMLElement>('[data-component="DemoStage"]')
        if (stage === null) throw new Error("DemoStage must render")
        if (stage.querySelector('[data-component="DemoStageSpotlight"]') !== null) {
            throw new Error("Zero-progress spotlight must not mount")
        }
        if (stage.querySelector('[data-component="DemoStagePointer"]') !== null) {
            throw new Error("Zero-progress pointer must not mount")
        }
        if (stage.querySelector('[data-component="DemoStageBeam"]') !== null) {
            throw new Error("Zero-progress beam must not mount")
        }
        const toasts = stage.querySelectorAll('[data-component="DemoStageToast"]')
        if (toasts.length !== 3) throw new Error(`Expected 3 visible toasts, got ${String(toasts.length)}`)
    },
}
