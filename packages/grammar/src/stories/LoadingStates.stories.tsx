import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { BellGlyph, Matrix, State, noop } from "./fixtures.js"

/*
 * The four states of a region (contexts/ui/state/read-states.yaml): loading (a first read with no data: the ready structure as geometry),
 * content, error (a failed read has its own place and never reads as empty) and empty (the read finished with nothing). One story per
 * component draws them together, in both families, light and dark. A component with no
 * empty answer of its own (a figures strip, a tile, a body) shows three.
 *
 * Loading is drawn from the rows the component was given (the block's same-shape placeholder), so each loading list below
 * is given rows that have the leading mark, supporting line and command its ready rows have.
 */

const meta: Meta = { title: "States/Loading states" }
export default meta
type Story = StoryObj

const failure: G.ErrorData = { message: "Could not load this. Check the connection.", actionLabel: "Try again", onAction: noop }

const rowOf = (id: string, title: string, description: string): G.ListRowData => ({
    id,
    title,
    description,
    leading: { avatar: { name: title } },
    badges: [{ label: "Active", tone: "success" }],
    action: { label: "Open", press: noop },
})
const rows: ReadonlyArray<G.ListRowData> = [
    rowOf("a", "Alex Morgan", "Owner, joined in March"),
    rowOf("b", "Sam Rivera", "Editor, joined in May"),
    rowOf("c", "Jo Kim", "Viewer, joined in June"),
]
const placeholderRows: ReadonlyArray<G.ListRowData> = rows.map((row) => ({ ...row, title: " ", description: " " }))
const emptyLine = <G.EmptyNotice message="Nobody here yet." />

/* ------------------------------------------------------------------ Section */

export const SectionStates: Story = {
    render: () => (
        <Matrix>
            <State label="Loading" direction="column">
                <G.Section kind="list" title="Members" count={3} description="Everyone on the team." meta="Updated now" action={<G.Link variant="head" href="#">Invite</G.Link>} items={placeholderRows} empty={emptyLine} isLoading />
            </State>
            <State label="Content" direction="column">
                <G.Section kind="list" title="Members" count={3} description="Everyone on the team." meta="Updated now" action={<G.Link variant="head" href="#">Invite</G.Link>} items={rows} empty={emptyLine} />
            </State>
            <State label="Error" direction="column">
                <G.Section kind="list" title="Members" count={3} description="Everyone on the team." action={<G.Link variant="head" href="#">Invite</G.Link>} items={[]} empty={emptyLine} error={failure} />
            </State>
            <State label="Empty" direction="column">
                <G.Section kind="list" title="Members" count={0} description="Everyone on the team." action={<G.Link variant="head" href="#">Invite</G.Link>} items={[]} empty={emptyLine} />
            </State>
            <State label="Region: loading, then error" direction="column">
                <G.Section title="Billing" description="Plan and invoices." isLoading><G.Text>Everything about billing.</G.Text></G.Section>
                <G.Section title="Billing" description="Plan and invoices." error={failure}><G.Text>Everything about billing.</G.Text></G.Section>
            </State>
        </Matrix>
    ),
}

/* ------------------------------------------------------------------ SurfaceCard, every kind */

const listSection = (items: ReadonlyArray<G.ListRowData>, status: { readonly isLoading?: boolean; readonly error?: G.ErrorData } = {}) => (
    <G.Section kind="list" title="Members" items={items} empty={emptyLine} {...status} />
)

export const SectionListStates: Story = {
    render: () => (
        <Matrix maxWidth={560}>
            <State label="Loading" direction="column">{listSection(placeholderRows, { isLoading: true })}</State>
            <State label="Content" direction="column">{listSection(rows)}</State>
            <State label="Error" direction="column">{listSection([], { error: failure })}</State>
            <State label="Empty" direction="column">{listSection([])}</State>
        </Matrix>
    ),
}

const figures: ReadonlyArray<G.Figure> = [
    { id: "a", term: "Revenue", value: "1,200", meta: "Today" },
    { id: "b", term: "Users", value: "40", meta: "Today" },
    { id: "c", term: "Refunds", value: "2", meta: "Today" },
]

export const SectionFiguresStates: Story = {
    render: () => (
        <Matrix maxWidth={720}>
            <State label="Loading" direction="column"><G.Section kind="figures" title="Today" items={figures} isLoading /></State>
            <State label="Content" direction="column"><G.Section kind="figures" title="Today" items={figures} /></State>
            <State label="Error" direction="column"><G.Section kind="figures" title="Today" items={figures} error={failure} /></State>
        </Matrix>
    ),
}

const disclosures: ReadonlyArray<G.AccordionItem> = [
    { id: "a", title: "How billing works", summary: "2 min", content: "You are billed monthly." },
    { id: "b", title: "Cancelling", summary: "1 min", content: "Cancel any time." },
]

export const SectionDisclosureStates: Story = {
    render: () => (
        <Matrix maxWidth={560}>
            <State label="Loading" direction="column"><G.Section title="Help" isLoading><G.Accordion label="Help" allowsMultipleExpanded items={disclosures} /></G.Section></State>
            <State label="Content" direction="column"><G.Section title="Help"><G.Accordion label="Help" allowsMultipleExpanded items={disclosures} /></G.Section></State>
            <State label="Error" direction="column"><G.Section title="Help" error={failure}><G.Accordion label="Help" allowsMultipleExpanded items={disclosures} /></G.Section></State>
        </Matrix>
    ),
}

export const SectionFiguresAndListStates: Story = {
    render: () => {
        const team = (list: ReadonlyArray<G.ListRowData>, status: { readonly isLoading?: boolean; readonly error?: typeof failure } = {}) => (
            <G.Stack gap="region">
                <G.Section kind="figures" title="Team" items={figures} {...status} />
                <G.Section kind="list" ariaLabel="Team members" items={list} empty={emptyLine} {...status} />
            </G.Stack>
        )
        return (
            <Matrix maxWidth={720}>
                <State label="Loading" direction="column">{team(placeholderRows, { isLoading: true })}</State>
                <State label="Content" direction="column">{team(rows)}</State>
                <State label="Error" direction="column">{team([], { error: failure })}</State>
            </Matrix>
        )
    },
}

export const SurfaceCardTileStates: Story = {
    render: () => {
        const tile = { kind: "tile", name: "Google Drive", mark: { icon: BellGlyph }, description: "Reads the files you share.", badge: { label: "Connected", tone: "success" }, action: { label: "Open", press: noop } } as const
        return (
            <Matrix maxWidth={360}>
                <State label="Loading" direction="column"><G.SurfaceCard {...tile} isLoading /></State>
                <State label="Content" direction="column"><G.SurfaceCard {...tile} /></State>
                <State label="Error" direction="column"><G.SurfaceCard {...tile} error={failure} /></State>
            </Matrix>
        )
    },
}

export const SurfaceCardBodyStates: Story = {
    render: () => (
        <Matrix maxWidth={560}>
            <State label="Loading" direction="column">
                <G.SurfaceCard label="Notes" isLoading><G.ListBox label="Notes" items={[{ id: "n", label: " ", description: " " }]} /></G.SurfaceCard>
            </State>
            <State label="Content" direction="column">
                <G.SurfaceCard label="Notes"><G.ListBox label="Notes" items={[{ id: "n", label: "Kickoff", description: "Agenda and owners" }]} /></G.SurfaceCard>
            </State>
            <State label="Error" direction="column">
                <G.SurfaceCard label="Notes" error={failure}><G.Text>Notes</G.Text></G.SurfaceCard>
            </State>
        </Matrix>
    ),
}

/* ------------------------------------------------------------------ ListBox, Timeline, DataTable */

const conversations: ReadonlyArray<G.ListBoxItem> = [
    { id: "a", label: "Alex Morgan", description: "Can we move the call to Friday?", leading: <G.Avatar name="Alex Morgan" size="md" isDecorative />, trailing: <G.Text role="caption">09:12</G.Text> },
    { id: "b", label: "Sam Rivera", description: "Sent the invoice", leading: <G.Avatar name="Sam Rivera" size="md" isDecorative />, trailing: <G.Text role="caption">Mon</G.Text> },
]
const placeholderConversations: ReadonlyArray<G.ListBoxItem> = conversations.map((item) => ({ ...item, label: " ", description: " " }))

export const ListBoxStates: Story = {
    render: () => (
        <Matrix maxWidth={420}>
            <State label="Loading" direction="column"><G.ListBox label="Conversations" items={placeholderConversations} isLoading emptyContent={<G.Text>No conversations.</G.Text>} /></State>
            <State label="Content" direction="column"><G.ListBox label="Conversations" items={conversations} emptyContent={<G.Text>No conversations.</G.Text>} /></State>
            <State label="Error" direction="column"><G.ListBox label="Conversations" items={[]} error={failure} emptyContent={<G.Text>No conversations.</G.Text>} /></State>
            <State label="Empty" direction="column"><G.ListBox label="Conversations" items={[]} emptyContent={<G.Text>No conversations.</G.Text>} /></State>
        </Matrix>
    ),
}

const history: ReadonlyArray<G.TimelineItem> = [
    { id: "a", title: "Order placed", timeLabel: "09:12", description: "Paid by card" },
    { id: "b", title: "Packed", timeLabel: "11:40", description: "Warehouse 2" },
]
const placeholderHistory: ReadonlyArray<G.TimelineItem> = history.map((item) => ({ ...item, title: " ", timeLabel: " ", description: " " }))

export const TimelineStates: Story = {
    render: () => (
        <Matrix maxWidth={520}>
            <State label="Loading" direction="column"><G.Timeline label="Order history" items={placeholderHistory} isLoading /></State>
            <State label="Content" direction="column"><G.Timeline label="Order history" items={history} /></State>
            <State label="Error" direction="column"><G.Timeline label="Order history" items={[]} error={failure} /></State>
            <State label="Empty" direction="column"><G.Timeline label="Order history" items={[]} /></State>
        </Matrix>
    ),
}

type Doc = { readonly id: string; readonly title: string; readonly level: string; readonly minutes: number }
const docs: ReadonlyArray<Doc> = [
    { id: "l1", title: "Getting started", level: "A1", minutes: 12 },
    { id: "l2", title: "Style guide", level: "A1", minutes: 18 },
]
const noDocs: ReadonlyArray<Doc> = []
const columns: ReadonlyArray<G.DataTableColumn> = [
    { id: "title", label: "Document", isRowHeader: true },
    { id: "level", label: "Level" },
    { id: "minutes", label: "Minutes", align: "end" },
]
const cell = (row: Doc, columnId: string) => (columnId === "title" ? row.title : columnId === "level" ? row.level : row.minutes)

export const DataTableStates: Story = {
    render: () => (
        <Matrix maxWidth={640}>
            <State label="Loading" direction="column"><G.DataTable label="Documents" columns={columns} rows={docs} renderCell={cell} isLoading emptyContent={emptyLine} /></State>
            <State label="Content" direction="column"><G.DataTable label="Documents" columns={columns} rows={docs} renderCell={cell} emptyContent={emptyLine} /></State>
            <State label="Error" direction="column"><G.DataTable label="Documents" columns={columns} rows={noDocs} renderCell={cell} error={failure} emptyContent={emptyLine} /></State>
            <State label="Empty" direction="column"><G.DataTable label="Documents" columns={columns} rows={noDocs} renderCell={cell} emptyContent={emptyLine} /></State>
        </Matrix>
    ),
}

/* ------------------------------------------------------------------ MessageBubble, PaneSection */

export const MessageBubbleStates: Story = {
    render: () => (
        <Matrix maxWidth={520}>
            <State label="Loading (a thread)" direction="column"><G.MessageBubble isLoading hasAvatar /></State>
            <State label="Content" direction="column">
                <G.MessageBubble body="Can we move the call to Friday?" author="Alex Morgan" meta="09:12" avatar={<G.Avatar name="Alex Morgan" size="md" isDecorative />} />
                <G.MessageBubble side="outgoing" body="Friday works." meta="09:14" />
            </State>
            <State label="Error" direction="column"><G.MessageBubble error={failure} /></State>
        </Matrix>
    ),
}

export const PaneSectionStates: Story = {
    render: () => (
        <div style={{ blockSize: "30rem" }}>
            <G.PaneGrid label="Three bands" areas={["a b c"]} rows={["fill"]}>
                <G.Pane area="a" content="full">
                    <G.PaneSection isLoading>
                        <G.Section kind="list" title="Members" count={3} items={placeholderRows} empty={emptyLine} />
                    </G.PaneSection>
                </G.Pane>
                <G.Pane area="b">
                    <G.PaneSection>
                        <G.Section kind="list" title="Members" count={3} items={rows} empty={emptyLine} />
                    </G.PaneSection>
                </G.Pane>
                <G.Pane area="c" content="full">
                    <G.PaneSection error={failure}>
                        <G.Section kind="list" title="Members" count={3} items={rows} empty={emptyLine} />
                    </G.PaneSection>
                </G.Pane>
            </G.PaneGrid>
        </div>
    ),
}
