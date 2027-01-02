import type { Meta, StoryObj } from "@storybook/react-vite"
import { expect } from "storybook/test"
import * as G from "../common/index.js"
import { CaretDownGlyph, EllipsisGlyph, Matrix, SettingsGlyph, State, noop } from "./fixtures.js"

/*
 * The head of a pane: the heads of a grid row share one height, the back control
 * appears only where one pane shows at a time, a long title truncates, and a loading head keeps its box. The PaneGrid
 * below is drawn in its own width, so the three-pane row shows the wide arrangement and the narrow story the phone's.
 */

const meta: Meta = { title: "Navigation & Data/Pane header" }
export default meta
type Story = StoryObj

const actions = <G.IconButton variant="border" source={EllipsisGlyph} label="More actions" />

const row = (title: string, isLoading = false) => (
    <div style={{ blockSize: "14rem" }}>
        <G.PaneGrid label="Heads" areas={{ base: ["head", "main"], medium: ["listHead head", "list main"] }} columns={{ base: ["fill"], medium: ["standard", "fill"] }} rows={{ base: ["auto", "fill"], medium: ["auto", "fill"] }}>
            <G.Pane area="list" content="full">
                <G.PaneSection><G.Text tone="muted">The list.</G.Text></G.PaneSection>
            </G.Pane>
            <G.Pane area="listHead" content="full">
                <G.PaneSection align="center">
                    <G.PaneHeader title="Inbox" actions={actions} isLoading={isLoading} />
                </G.PaneSection>
            </G.Pane>
            <G.Pane area="head" content="full">
                <G.PaneSection align="center">
                    <G.PaneHeader
                        title={title}
                        headingLevel={1}
                        description="Chat on the website - 5 minutes ago"
                        status={<G.Badge tone="warning">Needs a decision</G.Badge>}
                        actions={actions}
                        back={{ label: "Back to the list", onPress: noop }}
                        isLoading={isLoading}
                    />
                </G.PaneSection>
            </G.Pane>
            <G.Pane area="main" content="full">
                <G.PaneSection><G.Text tone="muted">The pane body.</G.Text></G.PaneSection>
            </G.Pane>
        </G.PaneGrid>
    </div>
)

export const PaneHeaderStates: Story = {
    render: () => (
        <Matrix>
            <State label="Ready" direction="column">{row("Alex Morgan")}</State>
            <State label="Loading (same box)" direction="column">{row("Alex Morgan", true)}</State>
            <State label="The way back is an address: the arrow is a link" direction="column">
                <G.PaneHeader title="Alex Morgan" headingLevel={1} back={{ label: "Back to the list", href: "#list", placement: "always" }} />
            </State>
            <State label="Long title" direction="column">{row("Alex Morgan and the whole of the extended family from the south")}</State>
        </Matrix>
    ),
}

/**
 * A long title on a phone (390): the title ends in an ellipsis before its status tag and the actions, which keep their size. A head whose title
 * is cut hard (no "...") is the defect this story holds.
 */
export const LongTitlePhone: Story = {
    parameters: { viewport: { defaultViewport: "mobile1" } },
    render: () => (
        <Matrix>
            <State label="Title, tag and two actions" direction="column">
                <G.PaneHeader title="Chăm sóc khách hàng thân thiết" description="Private room with this agent" status={<G.Badge>Agent</G.Badge>} actions={actions} back={{ label: "Back to the list", onPress: noop }} headingLevel={1} />
            </State>
        </Matrix>
    ),
}

const switcher = <G.IconButton variant="link" source={CaretDownGlyph} label="Open another one" />

/** The button that changes what the head names (`status`) stays beside the name: the name is cut before it, so heads side by side keep one height. A state in words still takes the next line of a narrow head. */
export const LongTitleWithSwitcher: Story = {
    render: () => (
        <Matrix>
            <State label="Three narrow heads side by side" direction="column">
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(16rem, 1fr))", gap: "1rem", alignItems: "start" }}>
                    <G.PaneHeader title="Orders" status={switcher} actions={actions} />
                    <G.PaneHeader title="Every order of the spring season that is still waiting for a reply" status={switcher} actions={actions} />
                    <G.PaneHeader title="Replies" actions={actions} />
                </div>
            </State>
            <State label="A state in words" direction="column">
                <div style={{ inlineSize: "20rem" }}>
                    <G.PaneHeader title="Every order of the spring season" status={<G.Badge tone="warning">Needs a decision</G.Badge>} actions={actions} />
                </div>
            </State>
        </Matrix>
    ),
}

/**
 * `drawerOpener` on a PaneHeader opens the drawer of a pane of the same grid (`collapse="drawer" trigger="head"`): the grid owns the open
 * state, so no page state is held. The icon button shows only where the rail's area is not arranged (below 48rem here) and takes the
 * action slot's place, so the head keeps its height at every width.
 */
export const HeadDrawerOpener: Story = {
    render: () => (
        <div style={{ height: "28rem", display: "flex" }}>
            <G.PaneGrid label="Conversation" areas={["main rail"]} columns={["fill", "standard"]}>
                <G.Pane area="main" label="Conversation">
                    <G.PaneSection align="center">
                        <G.PaneHeader title="Alex Chen" description="Chat, 2 min ago" actions={actions} drawerOpener={{ pane: "rail", icon: EllipsisGlyph, label: "Customer info" }} />
                    </G.PaneSection>
                    <G.PaneSection><G.Text>Messages</G.Text></G.PaneSection>
                </G.Pane>
                <G.Pane area="rail" content="full" label="Customer" collapse="drawer" trigger="head" collapseLabel="Customer info" closeLabel="Close">
                    <G.PaneSection gap="section">
                        <G.Heading level={3}>Customer</G.Heading>
                        <G.Text>Moc An, two branches.</G.Text>
                    </G.PaneSection>
                </G.Pane>
            </G.PaneGrid>
        </div>
    ),
}

const roomMembers: ReadonlyArray<G.AvatarGroupItem> = [
    { id: "mina", name: "Mina Nguyen" },
    { id: "alex", name: "Alex Tran" },
    { id: "kim", name: "Kim Le" },
    { id: "robin", name: "Robin Park" },
    { id: "sam", name: "Sam Lee" },
]

/** A group room's head: `mark` takes a Zalo-style `AvatarGroup layout="grid"` cluster (the size of one Avatar, so the head keeps its height); 2, 3, 4 and 5+ members. */
export const GroupRoomHead: Story = {
    render: () => (
        <Matrix>
            {[2, 3, 4, 5].map((count) => (
                <State key={count} label={`${count} members`} direction="column">
                    <G.PaneHeader
                        title="Design team"
                        description={`${count} members`}
                        mark={<G.AvatarGroup label={`Design team, ${count} members`} layout="grid" items={roomMembers.slice(0, count)} overflowLabel={(hidden) => `${hidden} more members`} />}
                        actions={actions}
                    />
                </State>
            ))}
            <State label="Loading (same box)" direction="column">
                <G.PaneHeader
                    title="Design team"
                    description="5 members"
                    mark={<G.AvatarGroup label="Design team, 5 members" layout="grid" items={roomMembers} overflowLabel={(hidden) => `${hidden} more members`} />}
                    isLoading
                />
            </State>
        </Matrix>
    ),
}

const PHONES = {
    phone320: { name: "Phone 320 x 640", styles: { width: "320px", height: "640px" }, type: "mobile" },
    phone375: { name: "Phone 375 x 812", styles: { width: "375px", height: "812px" }, type: "mobile" },
} as const

const atPhone320 = {
    parameters: { viewport: { options: PHONES }, grammar: { bleed: true } },
    globals: { viewport: { value: "phone320", isRotated: false } },
} as const

const atPhone375 = {
    parameters: { viewport: { options: PHONES }, grammar: { bleed: true } },
    globals: { viewport: { value: "phone375", isRotated: false } },
} as const

const detailDescription = "Khách Tấn Dũng, root, 203.113.152.10:22 (cổng quản trị qua máy chủ trung gian)"

/**
 * ONE LINE EACH ON A PHONE. In a workspace page the heads of a grid row share one height and the grid draws ONE divider under the row. Below
 * 36rem of the head's own width the title and the description are one line each, ended in an ellipsis, so a long description (an address, host:port)
 * never stacks into a narrow column; a wider head still lets the description wrap, and the row grows to the tallest head.
 */
export const DescriptionWrapsPhone: Story = {
    name: "Description on one line in a phone head (375)",
    ...atPhone375,
    render: () => (
        <G.Page chrome="panes" layout="workspace" header={{ title: "Máy chủ" }}>
            <G.PaneGrid label="Máy chủ" areas={{ base: ["detail"], medium: ["list detail"] }} columns={{ base: ["fill"], medium: ["standard", "fill"] }}>
                <G.Pane area="list" content="full" label="Danh sách">
                    <G.PaneSection align="center"><G.PaneHeader title="Máy chủ" description="3 máy" /></G.PaneSection>
                    <G.PaneSection><G.Text tone="muted">Danh sách.</G.Text></G.PaneSection>
                </G.Pane>
                <G.Pane area="detail" content="full" label="Chi tiết">
                    <G.PaneSection align="center">
                        <G.PaneHeader title="vps-tan-dung-01" headingLevel={1} description={detailDescription} back={{ label: "Về danh sách", onPress: noop }} />
                    </G.PaneSection>
                    <G.PaneSection><G.Text tone="muted">Nội dung của máy chủ.</G.Text></G.PaneSection>
                </G.Pane>
            </G.PaneGrid>
        </G.Page>
    ),
}

const secondary = {
    label: "Thêm thao tác",
    items: [
        { id: "check", label: "Kiểm tra", onPress: noop },
        { id: "edit", label: "Sửa thông tin", onPress: noop },
    ],
}

/**
 * ONE PRIMARY ACTION, THE REST IN `secondary`. A head keeps the single-Button rule (`actions`: the primary `Button` and icon buttons).
 * Further text commands go to `secondary`: `border` Buttons while the head is 36rem or wider, one "..." icon button with the same commands in its menu below
 * it (the head's own width, so a side pane folds them on a desktop too). At 375 three commands stay inside the phone's edge.
 */
export const SecondaryActions: Story = {
    name: "Primary action and secondary menu",
    render: () => (
        <Matrix>
            <State label="Wide head: secondary as Buttons" direction="column">
                <G.PaneHeader title="vps-tan-dung-01" headingLevel={1} description="root, 203.113.152.10:22" secondary={secondary} actions={<G.Button variant="primary" onPress={noop}>Cài đặt</G.Button>} />
            </State>
            <State label="Narrow head (320): secondary folds into the menu" direction="column">
                <div style={{ inlineSize: "20rem" }}>
                    <G.PaneHeader title="vps-tan-dung-01" headingLevel={1} description="root, 203.113.152.10:22" secondary={secondary} actions={<G.Button variant="primary" onPress={noop}>Cài đặt</G.Button>} />
                </div>
            </State>
        </Matrix>
    ),
}

export const SecondaryActionsPhone: Story = {
    name: "Primary action and secondary menu (375)",
    ...atPhone375,
    render: () => (
        <G.Page chrome="panes" layout="workspace" header={{ title: "Máy chủ" }}>
            <G.PaneGrid label="Máy chủ" areas={["detail"]} columns={["fill"]}>
                <G.Pane area="detail" content="full" label="Chi tiết">
                    <G.PaneSection align="center">
                        <G.PaneHeader
                            title="vps-tan-dung-01"
                            headingLevel={1}
                            description={detailDescription}
                            back={{ label: "Về danh sách", onPress: noop }}
                            secondary={secondary}
                            actions={<G.Button variant="primary" onPress={noop}>Cài đặt</G.Button>}
                        />
                    </G.PaneSection>
                    <G.PaneSection><G.Text tone="muted">Nội dung của máy chủ.</G.Text></G.PaneSection>
                </G.Pane>
            </G.PaneGrid>
        </G.Page>
    ),
}

/** The detail head of a phone: back, mark, a long title and description, the "..." menu and one long primary Button. */
const narrowPrimaryHead = (
    <G.Page chrome="panes" layout="workspace" header={{ title: "VPS của khách" }}>
        <G.PaneGrid label="VPS của khách" areas={{ base: ["detail"], medium: ["list detail"] }} columns={{ base: ["fill"], medium: ["standard", "fill"] }}>
            <G.Pane area="list" content="full" label="Danh sách">
                <G.PaneSection align="center"><G.PaneHeader title="Danh sách VPS" description="3 VPS" /></G.PaneSection>
                <G.PaneSection><G.Text tone="muted">Danh sách.</G.Text></G.PaneSection>
            </G.Pane>
            <G.Pane area="detail" content="full" label="Chi tiết">
                <G.PaneSection align="center">
                    <G.PaneHeader
                        title="Máy chính của cửa hàng trung tâm"
                        headingLevel={1}
                        description="Công ty Tấn Dũng, root@203.0.113.10:22"
                        mark={<G.IconTile source={SettingsGlyph} tone="neutral" />}
                        back={{ label: "Về danh sách", onPress: noop }}
                        secondary={secondary}
                        actions={<G.Button variant="primary" onPress={noop}>Cập nhật lên 1.4.0</G.Button>}
                    />
                </G.PaneSection>
                <G.PaneSection><G.Text tone="muted">Nội dung của máy.</G.Text></G.PaneSection>
            </G.Pane>
        </G.PaneGrid>
    </G.Page>
)

/**
 * THE PRIMARY ACTION DROPS BELOW THE TITLE ROW. Below 36rem of the head's own width the one primary `Button` of `actions` takes a line of its
 * own under the title row, start-aligned; the back control, the mark, the title with its description and the "..." menu keep the first row, and the
 * title and the description are one line each, ended in an ellipsis.
 */
export const NarrowPrimaryPhone375: Story = {
    name: "Narrow head: primary below the title row (375)",
    ...atPhone375,
    render: () => narrowPrimaryHead,
}

export const NarrowPrimaryPhone320: Story = {
    name: "Narrow head: primary below the title row (320)",
    ...atPhone320,
    render: () => narrowPrimaryHead,
}

/**
 * A SHORT TITLE KEEPS ITS BUTTON BESIDE IT. In a narrow head of words and one Button alone, the Button stays on the title's row while the words fit whole
 * beside it; a longer title still sends it to the line below.
 */
export const NarrowPrimaryBesideTitle: Story = {
    render: () => (
        <div style={{ inlineSize: 340 }}>
            <G.PaneHeader title="Thư" actions={<G.Button variant="primary" onPress={noop}>Soạn thư</G.Button>} />
            <G.PaneHeader title="Thay đổi đang chờ duyệt của cửa hàng" actions={<G.Button variant="primary" onPress={noop}>Tạo thay đổi</G.Button>} />
        </div>
    ),
    play: async ({ canvasElement }) => {
        const [short, long] = [...canvasElement.querySelectorAll(".starci-core-pane-header")].map((head) => ({
            copy: head.querySelector(".starci-core-pane-header-copy")?.getBoundingClientRect(),
            button: head.querySelector('[data-component="Button"]')?.getBoundingClientRect(),
            end: head.getBoundingClientRect().right,
        }))
        if (short?.copy === undefined || short.button === undefined || long?.copy === undefined || long.button === undefined) throw new Error("the heads are not drawn")
        await expect(short.button.top).toBeLessThan(short.copy.bottom)
        await expect(short.end - short.button.right).toBeLessThanOrEqual(16)
        await expect(long.button.top).toBeGreaterThanOrEqual(long.copy.bottom - 1)
    },
}

/** On a narrow head a name keeps its line: the state beside it takes the next one. */
export const NarrowNameWithStatus: Story = {
  render: () => (
    <div style={{ maxWidth: "22rem" }}>
      <G.PaneHeader title="Remind guests of their booked visits" status={<G.Badge tone="warning">Old copy</G.Badge>} back={{ label: "Back", onPress: noop, placement: "always" }} />
    </div>
  ),
}

const views = (selected: string) => <G.Tabs kind="views" label="Inbox" selectedKey={selected} onSelect={noop} items={[{ id: "messages", label: "Messages" }, { id: "mail", label: "Mail" }]} />

/** The name of a list pane (level 1) has the size of a page's name, and its views stand at one height whether a chat or a page to read stands beside them. */
export const ListNameWithViews: Story = {
    globals: { grammarFamily: "core" },
    render: () => (
        <Matrix>
            {["messages", "mail"].map((view) => (
                <State key={view} label={view === "mail" ? "Beside a page to read" : "Beside a chat"} direction="column">
                    <div style={{ blockSize: "20rem", display: "flex" }}>
                        <G.PaneGrid label={view} areas={{ base: ["list"], medium: ["list main"] }} columns={{ base: ["fill"], medium: ["list", "fill"] }}>
                            <G.Pane area="list" content="full" scroll label="Inbox">
                                <G.PaneSection gap="row">
                                    <G.PaneHeader title="Inbox" headingLevel={1} actions={actions} />
                                    {views(view)}
                                    <G.Text tone="muted">The list.</G.Text>
                                </G.PaneSection>
                            </G.Pane>
                            {view === "mail" ? (
                                <G.Pane area="main" content="full" label="Mail">
                                    <G.PaneSection align="center"><G.PaneHeader title="Alex Morgan" headingLevel={2} description="Mail" /></G.PaneSection>
                                </G.Pane>
                            ) : (
                                <G.Pane area="main" content="chat" label="Chat">
                                    <G.ChatFrame label="Chat" header={<G.PaneHeader title="Alex Morgan" headingLevel={2} description="Online" />} footer={<G.Text tone="muted">The composer.</G.Text>}>
                                        {null}
                                    </G.ChatFrame>
                                </G.Pane>
                            )}
                        </G.PaneGrid>
                    </div>
                </State>
            ))}
        </Matrix>
    ),
}

/** Nothing stands under the views where the list is empty: the notice is in the other pane. The views keep their height and have no line under them, as with a list after them. */
export const ListNameWithViewsAlone: Story = {
    globals: { grammarFamily: "core" },
    render: () => (
        <Matrix>
            {[false, true].map((hasList) => (
                <State key={String(hasList)} label={hasList ? "A list after the views" : "The views end the pane"} direction="column">
                    <div style={{ blockSize: "20rem", display: "flex" }}>
                        <G.PaneGrid label={hasList ? "With a list" : "Without a list"} areas={{ base: ["list", "main"], medium: ["list main"] }} columns={{ base: ["fill"], medium: ["list", "fill"] }} rows={{ base: ["auto", "fill"], medium: ["fill"] }}>
                            <G.Pane area="list" content="full" label="Inbox">
                                <G.PaneSection gap="row">
                                    <G.PaneHeader title="Inbox" headingLevel={1} actions={actions} />
                                    {views("mail")}
                                    {hasList ? <G.Text tone="muted">The list.</G.Text> : null}
                                </G.PaneSection>
                            </G.Pane>
                            <G.Pane area="main" content="full" label="Mail">
                                <G.PaneSection align="center" grow><G.EmptyNotice scope="page" message="No mail yet" description="A new mail shows here." /></G.PaneSection>
                            </G.Pane>
                        </G.PaneGrid>
                    </div>
                </State>
            ))}
        </Matrix>
    ),
}
