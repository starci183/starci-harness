import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { IconTile } from "../core/leaf/IconTile/index.js"
import { StepSequence, type StepSequenceItem } from "../core/composite/StepSequence/index.js"
import { Matrix, State } from "./fixtures.js"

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
