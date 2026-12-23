import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"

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
