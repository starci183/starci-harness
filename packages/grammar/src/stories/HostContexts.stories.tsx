import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State, contrast, noop } from "./fixtures.js"

const meta: Meta = { title: "Grammar/HostContexts" }
export default meta
type Story = StoryObj

const FOOTER_GROUPS = [
    {
        id: "product",
        label: "Product",
        links: [
            { id: "inbox", label: "Team inbox", href: "#inbox" },
            { id: "runs", label: "Automation runs", href: "#runs" },
        ],
    },
    {
        id: "company",
        label: "Company",
        links: [
            { id: "security", label: "Security overview", href: "#security" },
            { id: "status", label: "System status", href: "#status" },
        ],
    },
] as const

/** Footer links own their ink and hover underline via LinkHostContext (default and muted tones). */
export const FooterLinks: Story = {
    render: () => (
        <Matrix maxWidth={960}>
            <State label="Footer default link tone" direction="column">
                <G.Footer
                    label="Footer default"
                    brand={<G.Text role="label.item">NIVO Operations</G.Text>}
                    groups={FOOTER_GROUPS}
                    legal={<G.Link href="#privacy">Privacy policy</G.Link>}
                />
            </State>
            <State label="Footer muted link tone" direction="column">
                <G.Footer
                    label="Footer muted"
                    brand={<G.Text role="label.item">NIVO Operations</G.Text>}
                    groups={FOOTER_GROUPS}
                    linkTone="muted"
                    legal={<G.Link href="#terms">Terms of service</G.Link>}
                />
            </State>
        </Matrix>
    ),
    play: async ({ canvasElement }) => {
        const defaultLink = canvasElement.querySelector<HTMLElement>('[data-grammar-link-host="footer"]')
        const mutedLink = canvasElement.querySelector<HTMLElement>('[data-grammar-link-host="footer-muted"]')
        const legalLink = canvasElement.querySelector<HTMLElement>('[data-grammar-link-host="footer-legal"]')
        if (defaultLink === null) throw new Error("Footer default links must stamp data-grammar-link-host=\"footer\"")
        if (mutedLink === null) throw new Error("Footer muted links must stamp data-grammar-link-host=\"footer-muted\"")
        if (legalLink === null) throw new Error("Footer legal links must stamp data-grammar-link-host=\"footer-legal\"")
    },
}

/** Badge provides ChipHostContext so InlineStatus inherits chip typography in its own section. */
export const InlineStatusInBadge: Story = {
    render: () => (
        <Matrix maxWidth={640}>
            <State label="InlineStatus inside Badge chip" direction="row">
                <G.Badge tone="success" startContent={<G.InlineStatus state="done" label="Verified" />} />
                <G.Badge tone="info" startContent={<G.InlineStatus state="running" label="Syncing" />} />
                <G.Badge tone="warning" startContent={<G.InlineStatus state="waiting" label="Awaiting review" />} />
            </State>
        </Matrix>
    ),
    play: async ({ canvasElement }) => {
        const stamped = canvasElement.querySelectorAll<HTMLElement>('[data-component="InlineStatus"][data-grammar-in-chip="badge"]')
        if (stamped.length !== 3) throw new Error(`Expected 3 InlineStatus in Badge with data-grammar-in-chip="badge", got ${String(stamped.length)}`)
        for (const status of stamped) {
            const badge = status.closest('[data-component="Badge"]')
            if (badge === null) throw new Error("No badge round the status")
            const reads = contrast(getComputedStyle(status).color, getComputedStyle(badge).backgroundColor)
            if (reads < 4.5) throw new Error(`"${status.textContent}" reads at ${reads.toFixed(2)}:1 on its badge`)
        }
    },
}

/** EmptyNotice adapts via ChatThreadContext (ChatFrame) and PaneHostContext (Section), and Pagination adapts via PaneHostContext (DataTable footer). */
export const ThreadSectionAndTableHosts: Story = {
    render: () => (
        <Matrix maxWidth={960}>
            <State label="EmptyNotice inside ChatFrame thread" direction="column">
                <G.ChatFrame
                    label="Support thread"
                    header={<G.PaneHeader title="Billing Desk" />}
                    empty={<G.EmptyNotice message="No messages yet" description="New customer replies appear here in real time." />}
                />
            </State>
            <State label="EmptyNotice inside Section" direction="column">
                <G.Section title="Pending approvals">
                    <G.EmptyNotice message="All approvals settled" description="No outbound refunds are waiting for sign-off." isAllClear />
                </G.Section>
            </State>
            <State label="Pagination inside DataTable footer" direction="column">
                <G.DataTable
                    label="Recent invoices"
                    columns={[
                        { id: "id", label: "Invoice" },
                        { id: "customer", label: "Customer" },
                    ]}
                    rows={[{ id: "INV-1042", customer: "Hoa Moc Spa" }]}
                    renderCell={(row, columnId) => (columnId === "id" ? row.id : row.customer)}
                    emptyContent={<G.EmptyNotice message="No invoices" />}
                    footer={
                        <G.Pagination
                            label="Invoice pages"
                            page={1}
                            pageCount={4}
                            onPageChange={noop}
                            previousLabel="Previous"
                            nextLabel="Next"
                            pageLabel={(p) => `Page ${String(p)}`}
                            summary="1-10 of 38 invoices"
                        />
                    }
                />
            </State>
        </Matrix>
    ),
    play: async ({ canvasElement }) => {
        const threadNotice = canvasElement.querySelector<HTMLElement>('[data-component="EmptyNotice"][data-grammar-in-thread="true"]')
        const sectionNotice = canvasElement.querySelector<HTMLElement>('[data-component="EmptyNotice"][data-grammar-in-section="true"]')
        const tablePagination = canvasElement.querySelector<HTMLElement>('[data-component="Pagination"][data-grammar-in-table-footer="true"]')
        if (threadNotice === null) throw new Error("EmptyNotice inside ChatFrame must stamp data-grammar-in-thread=\"true\"")
        if (sectionNotice === null) throw new Error("EmptyNotice inside Section must stamp data-grammar-in-section=\"true\"")
        if (tablePagination === null) throw new Error("Pagination inside DataTable footer must stamp data-grammar-in-table-footer=\"true\"")
    },
}
