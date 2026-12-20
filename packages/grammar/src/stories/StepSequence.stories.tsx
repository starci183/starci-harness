import { useState } from "react"
import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { IconTile } from "../core/leaf/IconTile/index.js"
import { StepSequence, type StepSequenceItem, type StepSequenceStage } from "../core/composite/StepSequence/index.js"
import { Matrix, State, placeholderImage } from "./fixtures.js"

const meta: Meta = { title: "Composites/Step sequence" }
export default meta
type Story = StoryObj

const ONBOARDING_STEPS: ReadonlyArray<StepSequenceItem> = [
    {
        id: "connect",
        title: "Connect your operating channels",
        description: "Link inbox, calendar, and billing accounts so every request lands in one queue.",
    },
    {
        id: "assign",
        title: "Assign owners and approval limits",
        description: "Set which actions run automatically and which require a manager sign-off.",
    },
    {
        id: "review",
        title: "Review the first week of runs",
        description: "Inspect completed runs, adjust exception rules, and publish the standard playbook.",
    },
]

const CHAINED_STAGES: ReadonlyArray<StepSequenceItem> = [
    {
        id: "intake",
        title: "Capture incoming request",
        description: "Normalize channel messages into a structured work item with customer context.",
        meta: "Owner: Intake queue",
        facts: [
            { label: "Turnaround", value: "Under 2 minutes" },
            { label: "Output", value: "Scoped ticket" },
        ],
    },
    {
        id: "prepare",
        title: "Draft response and actions",
        description: "Pull prior orders, policies, and inventory status to assemble a ready proposal.",
        meta: "Owner: Operations assistant",
        facts: [
            { label: "Turnaround", value: "Instant" },
            { label: "Output", value: "Verified draft" },
        ],
    },
    {
        id: "approve",
        title: "Confirm before dispatch",
        description: "A human reviewer approves refunds or contract changes before anything leaves.",
        meta: "Owner: Team lead",
        facts: [
            { label: "Turnaround", value: "Same shift" },
            { label: "Output", value: "Signed record" },
        ],
    },
]

const CYCLE_STEPS: ReadonlyArray<StepSequenceItem> = [
    { id: "sense", title: "Observe demand", description: "Collect live customer signals across every channel." },
    { id: "plan", title: "Draft work", description: "Break each goal into verifiable tasks with owners." },
    { id: "own", title: "Human sign-off", description: "Accountable leads approve every binding decision." },
    { id: "run", title: "Execute reliably", description: "Run approved steps with full audit trails." },
    { id: "learn", title: "Update memory", description: "Capture outcomes so the next cycle starts sharper." },
]

/** IconTile step arm across the existing place ramp (`item` 20px default, `row` 40px, `head` 48px), neutral and focal accent tones, and loading parity. */
export const IconTileStepRamp: Story = {
    render: () => (
        <Matrix>
            <State label="Item size (20px default) neutral and focal accent" direction="row">
                <IconTile step={1} />
                <IconTile step={2} />
                <IconTile step={3} tone="accent" />
                <IconTile step={12} />
            </State>
            <State label="Row size (40px) neutral and focal accent" direction="row">
                <IconTile step={1} size="row" />
                <IconTile step={2} size="row" />
                <IconTile step={3} size="row" tone="accent" />
                <IconTile step={99} size="row" />
            </State>
            <State label="Head size (48px) neutral and focal accent" direction="row">
                <IconTile step={1} size="head" />
                <IconTile step={2} size="head" tone="accent" />
                <IconTile step={10} size="head" />
            </State>
            <State label="Loading parity (item, row, head)" direction="row">
                <IconTile step={1} isLoading />
                <IconTile step={2} size="row" isLoading />
                <IconTile step={3} size="head" isLoading />
            </State>
            <State label="Step IconTile beside neighbours inside a SurfaceCard" direction="column">
                <G.SurfaceCard>
                    <G.Cluster gap="row" align="center">
                        <IconTile step={1} size="row" ariaLabel="Step 1" />
                        <G.Stack gap="identity">
                            <G.Heading level={3}>Verify workspace domain</G.Heading>
                            <G.Text tone="muted">Add the TXT record to confirm ownership before inviting external partners.</G.Text>
                        </G.Stack>
                    </G.Cluster>
                </G.SurfaceCard>
            </State>
        </Matrix>
    ),
}

/** Ordered steps in horizontal and vertical orientations (IconTile receives row size via StepHostContext). */
export const OrderedSequence: Story = {
    render: () => (
        <Matrix>
            <State label="Ordered horizontal sequence" direction="column">
                <StepSequence label="Workspace onboarding steps" steps={ONBOARDING_STEPS} />
            </State>
            <State label="Ordered vertical sequence" direction="column">
                <StepSequence label="Vertical onboarding steps" steps={ONBOARDING_STEPS} orientation="vertical" />
            </State>
        </Matrix>
    ),
}

/** Chained stages with connectors, per-stage facts, and a shared footer note. */
export const ChainedStages: Story = {
    render: () => (
        <Matrix>
            <State label="Chained stages with facts and shared footer" direction="column">
                <StepSequence
                    label="Customer request stages"
                    steps={CHAINED_STAGES}
                    relation="chained"
                    footerNote="Every stage writes to the same audit log so handoffs never lose customer history."
                />
            </State>
        </Matrix>
    ),
}

/** Repeating cycle with a focal step and a return-loop closure note. */
export const RepeatingCycleWithFocalStep: Story = {
    render: () => (
        <Matrix>
            <State label="Repeating 5-step cycle with focal step 3" direction="column">
                <StepSequence
                    label="Operating cycle"
                    steps={CYCLE_STEPS}
                    relation="cycle"
                    focalStepId="own"
                    cycleNote="Outcomes from step 5 feed straight back into step 1 as shared context."
                />
            </State>
        </Matrix>
    ),
}

/** Loading state keeps known titles and matches ready box geometry; empty loading draws three placeholders. */
export const SkeletonParity: Story = {
    render: () => (
        <Matrix>
            <State label="Loading with known step titles" direction="column">
                <StepSequence label="Loading onboarding steps" steps={ONBOARDING_STEPS} isLoading />
            </State>
            <State label="Loading before step list arrives" direction="column">
                <StepSequence label="Loading empty sequence" steps={[]} isLoading />
            </State>
        </Matrix>
    ),
}

const TEAM_SCOPES: ReadonlyArray<StepSequenceItem> = [
    { id: "sales", title: "Nguyễn Thị Phương Thảo", description: "Keeps every lead answered within the hour and owns the follow-up list.", meta: "Sales", avatar: { name: "Nguyễn Thị Phương Thảo" } },
    { id: "ops", title: "Trần Minh Khoa", description: "Turns each confirmed order into a delivery plan and watches it to the door.", meta: "Operations", avatar: { name: "Trần Minh Khoa" } },
    { id: "agent", title: "Order assistant", description: "Drafts the quote and the reminder, then waits for a human sign-off.", meta: "Agent", avatar: { name: "Order assistant", kind: "agent" } },
    { id: "finance", title: "Lê Hoàng Anh", description: "Closes the books every Friday and answers every refund question.", meta: "Finance", avatar: { name: "Lê Hoàng Anh" } },
]

/** Each step names its owner with an `avatar` (initials without a picture, an agent mark), beside the step number, in a cycle and vertically. */
export const StepOwners: Story = {
    render: () => (
        <Matrix>
            <State label="Cycle of owned scopes" direction="column">
                <StepSequence
                    label="Who owns each part of the week"
                    steps={TEAM_SCOPES}
                    relation="cycle"
                    cycleNote="Finance hands the week's numbers back to sales on Monday morning."
                />
            </State>
            <State label="Vertical, owners beside long titles" direction="column">
                <StepSequence label="Owners, vertical" steps={TEAM_SCOPES} orientation="vertical" />
            </State>
            <State label="Loading keeps the avatar box" direction="column">
                <StepSequence label="Owners loading" steps={TEAM_SCOPES} isLoading />
            </State>
        </Matrix>
    ),
}

const GAPPED_CHAIN: ReadonlyArray<StepSequenceStage> = [
    { id: "lead", title: "Lead arrives", description: "From Zalo, the website form or a phone call.", gap: "Nobody is named to answer it, so the first reply waits until someone notices." },
    { id: "quote", title: "Quote is sent", description: "Prices and stock are checked by hand in a spreadsheet.", gap: "The follow-up after the quote lives in one person's head." },
    { id: "order", title: "Order is confirmed", description: "Payment arrives at the bank and is matched later.", gap: "Delivery learns about the order from a forwarded chat message." },
    { id: "deliver", title: "Goods are delivered", description: "The driver calls the customer from the truck.", gap: "Never drawn: the last stage has no next one." },
]

/** A chain of stages with holes: each stage's `gap` stands between it and the next as a warning item of the same list; the last stage's gap is never drawn. */
export const ChainWithGaps: Story = {
    render: () => (
        <Matrix>
            <State label="Chain of four stages with three gaps" direction="column">
                <StepSequence label="Where the order chain breaks" steps={GAPPED_CHAIN} relation="chained" />
            </State>
            <State label="Vertical chain with gaps" direction="column">
                <StepSequence label="Where the order chain breaks, vertical" steps={GAPPED_CHAIN} relation="chained" orientation="vertical" />
            </State>
            <State label="Gaps beside a neighbouring card" direction="column">
                <G.Grid
                    kind="pair"
                    leading={<StepSequence label="Chain beside a card" steps={GAPPED_CHAIN.slice(0, 3)} relation="chained" orientation="vertical" />}
                    trailing={<G.SurfaceCard label="With an owner per stage"><G.Text>Every hole gets a named owner and an agent that reminds them.</G.Text></G.SurfaceCard>}
                />
            </State>
            <State label="Loading chain keeps the gap boxes" direction="column">
                <StepSequence label="Chain loading" steps={GAPPED_CHAIN} relation="chained" isLoading />
            </State>
        </Matrix>
    ),
}

const STORY_STEPS: ReadonlyArray<StepSequenceItem> = [
    { id: "scattered", title: "Information is scattered", description: "Customers are in Zalo, leads in a sheet, money in the bank. Nobody sees enough to take the next step." },
    { id: "drifting", title: "Responsibility drifts", description: "Everyone assumes someone else called the customer back. The work has no owner." },
    { id: "output", title: "Output is not an outcome", description: "AI drafts quickly, but the customer still waits when nobody sends it and follows it through." },
]

/** A narrated sequence: `currentStepId` lights the step the reader is on (accent number and edge, `aria-current="step"`) and fades the others. */
export const NarratedSteps: Story = {
    render: () => (
        <Matrix>
            <State label="First step lit" direction="column">
                <StepSequence label="Why work gets lost, step 1" steps={STORY_STEPS} orientation="vertical" currentStepId="scattered" />
            </State>
            <State label="Middle step lit" direction="column">
                <StepSequence label="Why work gets lost, step 2" steps={STORY_STEPS} orientation="vertical" currentStepId="drifting" />
            </State>
            <State label="Horizontal, last step lit, with a focal step" direction="column">
                <StepSequence label="Why work gets lost, horizontal" steps={STORY_STEPS} currentStepId="output" focalStepId="drifting" />
            </State>
        </Matrix>
    ),
}

const PinnedStory = () => {
    const [step, setStep] = useState(0)
    const current = STORY_STEPS[step] ?? STORY_STEPS[0]
    return (
        <G.ScrollStage steps={STORY_STEPS.length} step={step} label={`Step ${String(step + 1)} of ${String(STORY_STEPS.length)}`} onStepChange={setStep}>
            <G.Grid
                kind="pair"
                relation="narrative-media"
                leading={<StepSequence label="Why work gets lost" steps={STORY_STEPS} orientation="vertical" {...(current === undefined ? {} : { currentStepId: current.id })} />}
                trailing={<G.Illustration src={placeholderImage(current?.title ?? "", 210)} alt={current?.title ?? ""} />}
            />
        </G.ScrollStage>
    )
}

/** The scroll story: a `ScrollStage` pins the list and the picture, and the step it reports is the list's `currentStepId`. */
export const PinnedScrollStory: Story = {
    render: () => (
        <Matrix>
            <State label="Scroll the stage: the lit step follows" direction="column">
                <PinnedStory />
            </State>
        </Matrix>
    ),
}
