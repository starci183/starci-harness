import type { Meta, StoryObj } from "@storybook/react-vite"
import { useState } from "react"
import * as G from "../common/index.js"
import { BellGlyph, FilterGlyph, SettingsGlyph, UploadGlyph, noop } from "./fixtures.js"

/**
 * THE CONTROL SIZE ON A PHONE (contexts/grammar/token/size.yaml): on a touch screen, or at most 40rem wide, every control is 44 tall, and an icon button 44
 * square; on a desk it is 40. Each story is one place where controls stand together, opened on a phone of 390. The last ones hold the parts whose drawing
 * stays small and whose room grows: that room takes empty space alone, so a neighbour's own drawing always answers.
 */
const meta: Meta = {
    title: "Leaves/Control size on a phone",
    parameters: { viewport: { options: { phone390: { name: "Phone 390 x 844", styles: { width: "390px", height: "844px" }, type: "mobile" } } } },
    globals: { viewport: { value: "phone390", isRotated: false } },
}
export default meta
type Story = StoryObj

const FARMS = [
    { id: "tan-dung", label: "Trại Tấn Dũng" },
    { id: "hoa-binh", label: "Trại Hoà Bình" },
]

const ORDER_TABS: ReadonlyArray<G.TabItem> = [
    { id: "all", label: "Tất cả", count: 24 },
    { id: "waiting", label: "Chờ giao", count: 8 },
    { id: "done", label: "Đã giao", count: 16 },
]

/** Commands beside each other: they wrap where they wrapped before, and the round one is as tall as the others. */
export const ButtonRow: Story = {
    render: () => (
        <G.Cluster gap="inline">
            <G.Button variant="primary" onPress={noop}>Duyệt</G.Button>
            <G.Button variant="border" onPress={noop}>Sửa nhanh</G.Button>
            <G.Button variant="danger" onPress={noop}>Huỷ đơn</G.Button>
            <G.IconButton glyph="more" label="Thêm thao tác" onPress={noop} />
        </G.Cluster>
    ),
}

/** Fields of three kinds and the submit under them, one field refused. */
export const FormWithError: Story = {
    render: () => (
        <G.SurfaceCard label="Người nhận" measure="formCompact">
            <G.Form label="Người nhận" onSubmit={noop}>
                <G.Input id="phone-size-name" name="name" label="Tên hiển thị" defaultValue="Anh Bảy" isRequired />
                <G.Input id="phone-size-email" name="email" label="Email" defaultValue="anhbay@example.test" isInvalid errorMessage="Hãy xác minh địa chỉ này trước khi lưu." />
                <G.Select label="Trại" options={FARMS} defaultValue="tan-dung" />
                <G.SearchField label="Đơn hàng" placeholder="DH0123" clearLabel="Xoá chữ" />
                <G.Checkbox label="Báo cho anh Bảy khi giao" />
                <G.Button variant="primary" type="submit" width="fill">Lưu thay đổi</G.Button>
            </G.Form>
        </G.SurfaceCard>
    ),
}

/** The foot of a card: its commands and the round "more" at its end. */
export const CardFoot: Story = {
    render: () => (
        <G.SurfaceCard
            label="Đơn DH0123"
            actions={(
                <>
                    <G.Button variant="border" onPress={noop}>Để sau</G.Button>
                    <G.Button variant="primary" onPress={noop}>Xác nhận giao</G.Button>
                </>
            )}
        >
            <G.Text>Anh Bảy đặt 40 kg cá, giao tới trại Tấn Dũng sáng mai.</G.Text>
        </G.SurfaceCard>
    ),
}

const Toolbar = () => {
    const [status, setStatus] = useState("all")
    return (
        <G.PageToolbar
            label="Lọc đơn hàng"
            tabs={{ label: "Lọc đơn hàng", items: ORDER_TABS, selectedKey: status, onSelect: setStatus }}
            search={<G.SearchField label="Tìm đơn" isLabelHidden placeholder="Tìm đơn" clearLabel="Xoá chữ" />}
            actions={(
                <>
                    <G.IconButton source={FilterGlyph} label="Bộ lọc" onPress={noop} />
                    <G.IconButton source={UploadGlyph} label="Tải lên" onPress={noop} />
                    <G.IconButton source={BellGlyph} label="Thông báo" onPress={noop} />
                    <G.IconButton source={SettingsGlyph} label="Cài đặt" onPress={noop} />
                </>
            )}
        />
    )
}

/** A toolbar: tabs, the search and icon buttons on one height. */
export const ToolbarWithIcons: Story = { render: () => <Toolbar /> }

const Pager = () => {
    const [page, setPage] = useState(3)
    return (
        <G.Pagination
            label="Trang đơn hàng"
            page={page}
            pageCount={12}
            onPageChange={setPage}
            previousLabel="Trước"
            nextLabel="Sau"
            pageLabel={(number) => `Trang ${number}`}
            summary="21 đến 30 trong 118 đơn"
        />
    )
}

/** The pages of a list: the two steps and the numbers. */
export const Pages: Story = { render: () => <Pager /> }

const Strips = () => {
    const [line, setLine] = useState("all")
    const [pill, setPill] = useState("waiting")
    return (
        <G.Stack gap="section">
            <G.Tabs label="Đơn hàng" items={ORDER_TABS} selectedKey={line} onSelect={setLine} panelId={(key) => `phone-size-line-${key}`} labelVisibility="always" />
            <G.Tabs kind="filter" label="Lọc theo giao hàng" items={ORDER_TABS} selectedKey={pill} onSelect={setPill} />
        </G.Stack>
    )
}

/** Tabs with a line under them, and the tabs that filter. */
export const TabStrips: Story = { render: () => <Strips /> }

const ACTION_LABELS: G.MessageActionsLabels = {
    react: "Thả cảm xúc",
    reply: "Trả lời",
    more: "Thêm",
    picker: "Cảm xúc",
    reactWith: (emoji) => `Thả ${emoji}`,
    allEmoji: "Tất cả cảm xúc",
}

const MarksRow = () => {
    const [tab, setTab] = useState("order")
    const [when, setWhen] = useState("morning")
    return (
        <G.Stack gap="section">
            <G.TagGroup
                label="Đang lọc"
                items={[{ id: "farm", label: "Trại Tấn Dũng" }, { id: "waiting", label: "Chờ giao" }, { id: "today", label: "Hôm nay" }, { id: "order", label: "DH0123" }]}
                onRemove={noop}
                removeLabel={(label) => `Bỏ ${label}`}
            />
            <G.SearchField label="Tìm đơn" defaultValue="DH0123 giao cho anh Bảy ở trại Tấn Dũng sáng mai" clearLabel="Xoá chữ" />
            <G.NoteTabs
                label="Ghi chú đang mở"
                tabs={[{ id: "order", title: "Đơn DH0123 giao trại Tấn Dũng" }, { id: "price", title: "Giá cá tháng này" }]}
                activeId={tab}
                onSelect={setTab}
                onClose={noop}
                closeLabel={(title) => `Đóng ${title}`}
            />
            <G.RadioGroup
                label="Giao lúc"
                orientation="horizontal"
                options={[{ value: "morning", label: "Sáng" }, { value: "noon", label: "Trưa" }, { value: "evening", label: "Chiều" }]}
                value={when}
                onValueChange={setWhen}
            />
            <G.ColorPicker
                label="Màu của trại"
                defaultValue="#2563EB"
                openLabel="Chọn màu của trại"
                presetsLabel="Màu gợi ý"
                presets={[{ value: "#2563EB", label: "Xanh dương" }, { value: "#0F766E", label: "Xanh ngọc" }, { value: "#15803D", label: "Xanh lá" }, { value: "#DC2626", label: "Đỏ" }, { value: "#3F3F46", label: "Xám" }]}
            />
            <G.Stack gap="identity">
                <G.Cluster gap="inline" justify="between">
                    <G.Text role="label.field">Mật khẩu</G.Text>
                    <G.TextAction onPress={noop}>Quên mật khẩu?</G.TextAction>
                </G.Cluster>
                <G.Input id="phone-size-password" name="password" label="Mật khẩu" isLabelHidden kind="password" />
            </G.Stack>
        </G.Stack>
    )
}

/** The small marks: a chip's cross, the clear mark behind a long search, a tab's close mark, short choices, a colour, the action beside a field's label. */
export const SmallMarks: Story = { render: () => <MarksRow /> }

const TWELVE_STEPS: ReadonlyArray<G.StepperStep> = Array.from({ length: 12 }, (_, index) => ({ id: `step-${String(index + 1)}`, label: `Bước ${String(index + 1)}` }))

/** A bar of twelve steps: each is narrower than a finger, and a press opens the step under it, never the next one. */
export const BarOfTwelveSteps: Story = { render: () => <G.Stepper kind="bar" label="Nhận trại mới" steps={TWELVE_STEPS} currentStepId="step-4" onStepSelect={noop} /> }

/** Reactions beside a message's words and beside a key: the words and the key keep their own area. */
export const ReactionBesideReplyKey: Story = {
    render: () => (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <G.MessageBubble
                author="Anh Bảy"
                content="card"
                body={<G.Text role="body">Đơn DH0123: 40 kg cá, giao trại Tấn Dũng.</G.Text>}
                replyKeyboard={{ kind: "rows", label: "Trả lời nhanh", rows: [[{ id: "yes", label: "Giao luôn", kind: "primary", onPress: noop }, { id: "no", label: "Để sau", onPress: noop }]] }}
                reactions={[{ emoji: "👍", count: 2, mine: false }]}
                messageActions={{ labels: ACTION_LABELS, onReact: noop }}
            />
            <G.MessageBubble side="outgoing" body="Mai em giao cho anh Bảy lúc 7 giờ." reactions={[{ emoji: "👍", count: 1, mine: false }]} messageActions={{ labels: ACTION_LABELS, onReact: noop }} />
            <G.MessageBubble author="Anh Bảy" body="Ừ, giao sớm nhé." />
        </div>
    ),
}

/** Files that say no facts: the source link stands right under the name, and each answers on its own. */
export const FilesWithoutFacts: Story = {
    render: () => (
        <G.MediaGrid
            label="Tệp của trại"
            onOpen={noop}
            empty="Chưa có tệp"
            items={[
                { id: "a", kind: "document", name: "bang-gia-ca.pdf", src: null, source: { label: "Đơn DH0123", href: "#a" } },
                { id: "b", kind: "audio", name: "loi-nhan-anh-bay.mp3", src: null, source: { label: "Trại Tấn Dũng", href: "#b" } },
            ]}
        />
    ),
}
