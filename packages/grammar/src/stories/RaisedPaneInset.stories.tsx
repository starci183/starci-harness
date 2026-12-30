import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { BookGlyph, HomeGlyph } from "./fixtures.js"

const meta: Meta = { title: "Surfaces/Raised pane inset", parameters: { layout: "fullscreen", grammar: { bleed: true } } }
export default meta
type Story = StoryObj

const lines = Array.from({ length: 40 }, (_, index) => <G.Text key={index}>Dòng thư {index + 1}</G.Text>)

/**
 * A list beside an open mail, under a trail and no title. Core raises the mail as a card, so its content stands as far from the card's right edge as from its
 * left; Offset Pop raises nothing, so the last pane's content ends on the page's edge. Nothing is kept for a scrollbar in either.
 */
export const ListAndThread: Story = {
    render: () => (
        <div style={{ blockSize: "100vh", display: "flex", flexDirection: "column" }}>
            <G.Page chrome="panes" header={{ breadcrumbs: { label: "Đường dẫn", items: [{ id: "home", label: "Hoa Mộc Spa", href: "#" }, { id: "mail", label: "Thư" }] } }}>
                <G.PaneGrid label="Thư" areas={{ base: ["thread"], medium: ["list thread"] }} columns={{ base: ["fill"], medium: ["list", "fill"] }}>
                    <G.Pane area="list" content="full" label="Danh sách"><G.PaneSection><G.Text>Phương Hà</G.Text></G.PaneSection></G.Pane>
                    <G.Pane area="thread" content="full" label="Thư đang đọc" footer={<G.PaneSection as="footer"><G.Text>Trả lời</G.Text></G.PaneSection>}>
                        <G.PaneSection scroll={{ label: "Nội dung thư" }}><G.Divider />{lines}</G.PaneSection>
                    </G.Pane>
                </G.PaneGrid>
            </G.Page>
        </div>
    ),
    play: async ({ canvasElement }) => {
        await new Promise((resolve) => setTimeout(resolve, 300))
        const pane = canvasElement.querySelector<HTMLElement>('[data-grammar-pane-area="thread"]')
        const scroller = pane?.querySelector<HTMLElement>('[data-grammar-pane-section-scroll="true"]')
        const content = scroller?.querySelector<HTMLElement>(".starci-core-pane-section-content")
        if (pane == null || scroller == null || content == null) throw new Error("The thread pane was not drawn")
        if (scroller.scrollHeight <= scroller.clientHeight) throw new Error("The mail does not scroll, so the story proves nothing")
        if (scroller.offsetWidth !== scroller.clientWidth) throw new Error("The scroller keeps room for a scrollbar")
        const style = getComputedStyle(content)
        const [start, end] = [parseFloat(style.paddingInlineStart), parseFloat(style.paddingInlineEnd)]
        const isRaised = parseFloat(getComputedStyle(pane).marginInlineEnd) > 0
        const family = canvasElement.querySelector("[data-grammar-family]")?.getAttribute("data-grammar-family")
        if (window.innerWidth >= 1024 && family === "core" && !isRaised) throw new Error("Core did not raise the thread pane")
        if (isRaised && start !== end) throw new Error(`The raised pane's insets differ: ${String(start)} and ${String(end)}`)
        const footer = pane.querySelector<HTMLElement>(".starci-core-pane-footer .starci-core-pane-section") ?? pane.querySelector<HTMLElement>("footer.starci-core-pane-section")
        if (footer !== null && parseFloat(getComputedStyle(footer).paddingInlineEnd) !== end) throw new Error("The footer ends on another line than the mail")
    },
}

const groups: ReadonlyArray<G.SidebarGroup> = [
    { id: "main", label: "Chính", items: [{ id: "home", label: "Trang chủ", source: HomeGlyph }, { id: "mail", label: "Thư", source: BookGlyph }] },
]

/** One white pane under a title and tabs, beside a sidebar that stands at every width. */
const besideSidebar = (isCollapsed: boolean) => (
    <G.WorkspaceShell
        viewport="fixed"
        header={<G.TopBar position="static" brand={<G.IdentityLockup title="Hoa Mộc Spa" subtitle="Chủ spa" />} />}
        navigation={<G.Sidebar label="Không gian làm việc" groups={groups} selectedKey="mail" isCollapsed={isCollapsed} />}
        navigationLabel="Điều hướng"
        navigationTrack="intrinsic"
        navigationVisibility="always"
        primaryLabel="Thư"
        primary={
            <G.Page chrome="panes" header={{ title: "Thư", tabs: { label: "Thư", selectedKey: "inbox", items: [{ id: "inbox", label: "Hộp thư đến" }, { id: "sent", label: "Đã gửi" }] } }}>
                <G.PaneGrid label="Thư" areas={["main"]}>
                    <G.Pane area="main" content="full" label="Hộp thư đến"><G.PaneSection>{lines.slice(0, 5)}</G.PaneSection></G.Pane>
                </G.PaneGrid>
            </G.Page>
        }
    />
)

/**
 * The white pane is a card or a flat ground, never half of each: where it stands off the sides it is round and stands off the tabs, on the title's own start edge;
 * where it is square it touches both sides. The window's width does not decide it, the room beside the sidebar does.
 */
const wholeCardOrFlat = async ({ canvasElement }: { readonly canvasElement: HTMLElement }) => {
    await new Promise((resolve) => setTimeout(resolve, 300))
    const grid = canvasElement.querySelector<HTMLElement>(".starci-core-pane-grid")
    const pane = canvasElement.querySelector<HTMLElement>('[data-grammar-pane-area="main"]')
    const title = canvasElement.querySelector<HTMLElement>(".starci-core-page-header h1")
    if (grid === null || pane === null || title === null) throw new Error("The page was not drawn")
    if (canvasElement.querySelector("[data-grammar-family]")?.getAttribute("data-grammar-family") !== "core") return
    const [outer, inner] = [grid.getBoundingClientRect(), pane.getBoundingClientRect()]
    const [start, end] = [inner.left - outer.left, outer.right - inner.right]
    const isRound = parseFloat(getComputedStyle(pane).borderTopLeftRadius) > 0
    if (Math.abs(start - end) > 1) throw new Error(`The pane stands ${String(start)} from one side and ${String(end)} from the other`)
    if (isRound !== start > 1) throw new Error(`The pane is ${isRound ? "round" : "square"} and stands ${String(start)} off the side`)
    if (isRound && Math.abs(inner.left - title.getBoundingClientRect().left) > 1) throw new Error("The card and the title start on two edges")
}

export const BesideAnOpenSidebar: Story = { render: () => besideSidebar(false), play: wholeCardOrFlat }

export const BesideAFoldedSidebar: Story = { render: () => besideSidebar(true), play: wholeCardOrFlat }
