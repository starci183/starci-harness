import { useState } from "react"
import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Marketing/ScrollStage" }
export default meta
type Story = StoryObj

const WALKTHROUGH_STEPS = [
    {
        title: "Connect your inbox and channels",
        summary: "Incoming messages from customer chat, email and booking forms land in one queue with their full thread history.",
        badge: "Step 1",
    },
    {
        title: "Assign specialists by topic",
        summary: "Routing rules match each conversation to the right queue and draft a response before a teammate opens the thread.",
        badge: "Step 2",
    },
    {
        title: "Approve actions before they leave",
        summary: "Refunds, schedule changes and outbound quotes pause for one-click owner sign-off with the exact diff beside the button.",
        badge: "Step 3",
    },
    {
        title: "Track outcomes in one ledger",
        summary: "Every resolved ticket, approved quote and follow-up task updates the daily summary automatically.",
        badge: "Step 4",
    },
] as const

const InteractiveWalkthrough = () => {
    const [activeStep, setActiveStep] = useState(0)
    const [isReduced, setIsReduced] = useState(false)
    const current = WALKTHROUGH_STEPS[activeStep] ?? WALKTHROUGH_STEPS[0]

    return (
        <G.ScrollStage
            steps={WALKTHROUGH_STEPS.length}
            step={activeStep}
            label={`Step ${String(activeStep + 1)} of ${String(WALKTHROUGH_STEPS.length)}`}
            onStepChange={setActiveStep}
            onReducedMotionChange={setIsReduced}
        >
            <G.SurfaceCard>
                <G.Stack gap="section">
                    <G.Cluster gap="inline" align="center" justify="between">
                        <G.Badge tone="neutral">{current.badge}</G.Badge>
                        <G.Text role="caption" tone="muted">
                            {isReduced ? "Static layout (reduced motion)" : "Scroll to advance"}
                        </G.Text>
                    </G.Cluster>
                    <G.Heading level={2}>{current.title}</G.Heading>
                    <G.Text>{current.summary}</G.Text>
                    <G.Cluster gap="inline">
                        {WALKTHROUGH_STEPS.map((item, index) => (
                            <G.Button
                                key={item.badge}
                                variant={index === activeStep ? "primary" : "border"}
                                onPress={() => setActiveStep(index)}
                            >
                                {item.badge}
                            </G.Button>
                        ))}
                    </G.Cluster>
                </G.Stack>
            </G.SurfaceCard>
        </G.ScrollStage>
    )
}

/** Interactive scroll-driven stage with four real steps, live step indicator and reduced-motion awareness. */
export const InteractiveRunway: Story = {
    render: () => (
        <Matrix maxWidth={960}>
            <InteractiveWalkthrough />
        </Matrix>
    ),
    parameters: { grammar: { minHeight: "340vh" } },
    play: async ({ canvasElement }) => {
        const root = canvasElement.querySelector<HTMLElement>('[data-component="ScrollStage"]')
        if (root === null) throw new Error("ScrollStage root must render")
        if (root.dataset.tier !== "frame") throw new Error(`Expected data-tier="frame", got ${String(root.dataset.tier)}`)
        if (root.dataset.grammarScrollStageSteps !== "4") {
            throw new Error(`Expected 4 steps, got ${String(root.dataset.grammarScrollStageSteps)}`)
        }
        const dotsWrap = root.querySelector<HTMLElement>(".starci-core-scroll-stage-dots")
        if (dotsWrap === null || dotsWrap.getAttribute("role") !== "img") {
            throw new Error("ScrollStage progress dots must have role=\"img\"")
        }
        const dots = root.querySelectorAll<HTMLElement>(".starci-core-scroll-stage-dot")
        if (dots.length !== 4) throw new Error(`Expected 4 progress dots, got ${String(dots.length)}`)
        const activeDots = root.querySelectorAll<HTMLElement>('.starci-core-scroll-stage-dot[data-active="true"]')
        if (activeDots.length !== 1) throw new Error(`Expected exactly 1 active dot, got ${String(activeDots.length)}`)
    },
}

/** Controlled step states drawn beside neighbouring copy: first, middle and final step active. */
export const ControlledSteps: Story = {
    render: () => (
        <Matrix maxWidth={960}>
            <State label="First step active (step 0 of 3)" direction="column">
                <G.ScrollStage steps={3} step={0} label="Step 1 of 3">
                    <G.SurfaceCard>
                        <G.Stack gap="row">
                            <G.Heading level={3}>{WALKTHROUGH_STEPS[0].title}</G.Heading>
                            <G.Text>{WALKTHROUGH_STEPS[0].summary}</G.Text>
                        </G.Stack>
                    </G.SurfaceCard>
                </G.ScrollStage>
            </State>
            <State label="Middle step active (step 1 of 3)" direction="column">
                <G.ScrollStage steps={3} step={1} label="Step 2 of 3">
                    <G.SurfaceCard>
                        <G.Stack gap="row">
                            <G.Heading level={3}>{WALKTHROUGH_STEPS[1].title}</G.Heading>
                            <G.Text>{WALKTHROUGH_STEPS[1].summary}</G.Text>
                        </G.Stack>
                    </G.SurfaceCard>
                </G.ScrollStage>
            </State>
            <State label="Final step active (step 2 of 3)" direction="column">
                <G.ScrollStage steps={3} step={2} label="Step 3 of 3">
                    <G.SurfaceCard>
                        <G.Stack gap="row">
                            <G.Heading level={3}>{WALKTHROUGH_STEPS[2].title}</G.Heading>
                            <G.Text>{WALKTHROUGH_STEPS[2].summary}</G.Text>
                        </G.Stack>
                    </G.SurfaceCard>
                </G.ScrollStage>
            </State>
        </Matrix>
    ),
    play: async ({ canvasElement }) => {
        const stages = canvasElement.querySelectorAll<HTMLElement>('[data-component="ScrollStage"]')
        if (stages.length !== 3) throw new Error(`Expected 3 ScrollStage instances, got ${String(stages.length)}`)
        stages.forEach((stage, index) => {
            if (stage.dataset.grammarScrollStageStep !== String(index)) {
                throw new Error(`Stage ${String(index)} expected step ${String(index)}, got ${String(stage.dataset.grammarScrollStageStep)}`)
            }
            const dots = stage.querySelectorAll<HTMLElement>(".starci-core-scroll-stage-dot")
            if (dots[index]?.dataset.active !== "true") {
                throw new Error(`Stage ${String(index)} dot ${String(index)} must be active`)
            }
        })
    },
}

/** Narrow container (phone width): progress dots stay hidden so they never crowd stage content. */
export const NarrowContainer: Story = {
    render: () => (
        <Matrix maxWidth={390}>
            <State label="Phone width (390px)" direction="column">
                <G.ScrollStage steps={3} step={1} label="Step 2 of 3">
                    <G.SurfaceCard>
                        <G.Stack gap="row">
                            <G.Heading level={3}>{WALKTHROUGH_STEPS[1].title}</G.Heading>
                            <G.Text>{WALKTHROUGH_STEPS[1].summary}</G.Text>
                        </G.Stack>
                    </G.SurfaceCard>
                </G.ScrollStage>
            </State>
        </Matrix>
    ),
}
