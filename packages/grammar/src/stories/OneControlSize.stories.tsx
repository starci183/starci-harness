import type { Meta, StoryObj } from "@storybook/react-vite"
import { parseDate, parseTime } from "@internationalized/date"
import { useState, type ReactNode } from "react"
import * as G from "../common/index.js"
import { RowMore } from "../core/RowMore.js"
import { BellGlyph, Matrix, SettingsGlyph, State, familyScope, noop } from "./fixtures.js"

/**
 * ONE CONTROL SIZE (0.64.49, owner 2026-12-02: "mặc định là input, select, accordion,... nó là size này bất kể cùng hàng hay lệch hàng; button cũng
 * thế, k có button nhỏ hơn"). Every control stands at the field height, 40, side by side: the fields, every Select appearance, the three Button looks,
 * the deprecated `size="sm"` (it renders as the default), the icon-only and ghost row buttons, the add chip, the trigger rows and the press targets.
 * Then the rows that hold them: a toolbar, a section head, a list row, a nav item. Proof is this story and the law DNA-COMMON-ONE-CONTROL-SIZE.
 */
const meta: Meta = { title: "Leaves/One control size" }
export default meta
type Story = StoryObj

const PLAN = [
    { id: "starter", label: "Starter" },
    { id: "team", label: "Team" },
]

const STATUS_TABS: ReadonlyArray<G.TabItem> = [
    { id: "all", label: "Tất cả", count: 24 },
    { id: "running", label: "Đang chạy", count: 8 },
    { id: "done", label: "Xong", count: 16 },
]

const FAQ: ReadonlyArray<G.AccordionItem> = [{ id: "billing", title: "Tính phí thế nào?", content: "Theo số chỗ đang dùng mỗi tháng." }]

const LABELS = { copyLabel: "Sao chép", copiedLabel: "Đã chép", copyErrorLabel: "Không chép được" } as const

/** The row a story measures: every child centred on one line, so a control taller or shorter than 40 shows at once. */
const Row = ({ name, children }: { readonly name: string; readonly children: ReactNode }) => (
    <div data-story-one-size={name} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem" }}>{children}</div>
)

const Controls = () => {
    const [open, setOpen] = useState(false)
    return (
        <Matrix>
            <State label="Fields: Input, SearchField, NumberField, ComboBox, DateField, TimeField, CopyField (40)" direction="column">
                <Row name="fields">
                    <G.Input id="one-size-name" name="name" label="Tên" isLabelHidden placeholder="Tên" />
                    <G.SearchField label="Tìm" isLabelHidden placeholder="Tìm" clearLabel="Xoá" />
                    <G.NumberField label="Số chỗ" isLabelHidden defaultValue={4} />
                    <G.ComboBox label="Gói" isLabelHidden options={PLAN} defaultValue="team" />
                    <G.DateField label="Ngày" isLabelHidden defaultValue={parseDate("2026-12-02")} />
                    <G.TimeField label="Giờ" isLabelHidden defaultValue={parseTime("09:30")} />
                    <G.CopyField label="Webhook" value="https://example.com/hooks/26465cdf" {...LABELS} />
                </Row>
            </State>
            <State label="Select in every appearance: field, pill, compact (40, compact is a look)" direction="column">
                <Row name="selects">
                    <G.Select label="Gói" isLabelHidden options={PLAN} defaultValue="starter" />
                    <G.Select label="Gói" isLabelHidden appearance="pill" prefix="Gói:" options={PLAN} defaultValue="starter" />
                    <G.Select label="Gói" isLabelHidden appearance="compact" options={PLAN} defaultValue="team" />
                </Row>
            </State>
            <State label="Button primary, border, danger, the deprecated size sm (renders 40), IconButton, ghost row ..., TagGroup onAdd" direction="column">
                <Row name="buttons">
                    <G.Button variant="primary" onPress={noop}>Lưu</G.Button>
                    <G.Button variant="border" onPress={noop}>Huỷ</G.Button>
                    <G.Button variant="danger" onPress={noop}>Xoá</G.Button>
                    <G.Button variant="border" size="sm" onPress={noop}>sm (deprecated)</G.Button>
                    <G.IconButton source={BellGlyph} label="Thông báo" />
                    <G.IconButton source={SettingsGlyph} label="Cài đặt" size="sm" />
                    <RowMore label="Thêm thao tác" />
                    <G.TagGroup label="Cách bắt đầu" items={[]} onAdd={noop} addLabel="Thêm cách bắt đầu" />
                </Row>
            </State>
            <State label="Press targets: RowExpander, interactive Avatar md and sm, compact Switch (40 targets)" direction="column">
                <Row name="targets">
                    <G.RowExpander isExpanded={open} label="Xem chi tiết" onExpandedChange={setOpen} />
                    <G.Avatar name="Alex Morgan" onPress={() => undefined} />
                    <G.Avatar name="Alex Morgan" size="sm" onPress={() => undefined} />
                    <G.Switch label="Bật" isLabelHidden kind="compact" />
                </Row>
            </State>
            <State label="Trigger rows: Accordion, Disclosure, quiet Disclosure (40)" direction="column">
                <div data-story-one-size="triggers" style={{ display: "grid", gap: "0.5rem", inlineSize: "min(100%, 28rem)" }}>
                    <G.Accordion label="Câu hỏi" items={FAQ} />
                    <G.Disclosure title="Nâng cao" body="Phần gấp lại." />
                    <G.Disclosure kind="quiet" title="Chi tiết kỹ thuật" body="Phần gấp lại." />
                </div>
            </State>
        </Matrix>
    )
}

/** Every control at the one size, side by side, light and dark. */
export const EveryControlAtForty: Story = {
    parameters: { grammar: { catalog: true } },
    render: (_, { globals }) => (
        <G.GrammarRoot {...familyScope(globals)}>
            <Controls />
        </G.GrammarRoot>
    ),
}

const ToolbarRow = () => {
    const [status, setStatus] = useState("all")
    const [plan, setPlan] = useState<string | null>("team")
    return (
        <G.PageToolbar
            label="Lọc theo trạng thái"
            tabs={{ label: "Lọc theo trạng thái", items: STATUS_TABS, selectedKey: status, onSelect: setStatus }}
            search={<G.SearchField label="Tìm" isLabelHidden placeholder="Tìm luồng" clearLabel="Xoá" />}
            filters={<G.Select label="Gói" isLabelHidden appearance="compact" options={PLAN} value={plan} onValueChange={setPlan} />}
            actions={<G.Button variant="border" onPress={noop}>Tải lên</G.Button>}
        />
    )
}

const ROWS = [
    { id: "a", title: "Chat", description: "Nhận tin nhắn của khách" },
    { id: "b", title: "Email", description: "Nhận thư của khách" },
]

/** Density: the rows that hold a control still fit it, each at least 40 tall (a toolbar, a section head, a list row's action). */
export const RowsThatHoldAControl: Story = {
    render: (_, { globals }) => (
        <G.GrammarRoot {...familyScope(globals)}>
            <Matrix>
                <State label="Toolbar: tabs, search, a compact Select and a command on one 40 row" direction="column">
                    <div data-story-one-size="toolbar" style={{ inlineSize: "min(100%, 56rem)" }}>
                        <ToolbarRow />
                    </div>
                </State>
                <State label="Section head (40) with its border Button" direction="column">
                    <div data-story-one-size="section-head" style={{ inlineSize: "min(100%, 40rem)" }}>
                        <G.Section kind="list" title="Kênh đã gắn" count={2} items={ROWS} empty={<G.EmptyNotice message="Chưa có kênh" />} action={<G.Button variant="border" onPress={noop}>Gắn thêm</G.Button>} />
                    </div>
                </State>
            </Matrix>
        </G.GrammarRoot>
    ),
}

/**
 * THE FOUR LOOKS (0.64.51; corrected 0.64.53): `primary`, `border`, `danger` and `link` side by side at the one 40 box, as a Button and as an IconButton;
 * `link` paints nothing in any state: clear at rest, its content 0.6 on hover and press, the accent ink when active, 0.3 when disabled, the focus ring kept.
 * Then WHERE `link` goes (owner 2026-12-03, only a TIGHT spot) beside where it never goes (page header actions, a dialog footer, an empty state's call,
 * a row action a person must take now: `border` or `primary`).
 */
export const FourLooksAtForty: Story = {
    parameters: { grammar: { catalog: true } },
    render: (_, { globals }) => (
        <G.GrammarRoot {...familyScope(globals)}>
            <Matrix>
                <State label="Button: primary, border, danger, link (40)" direction="column">
                    <Row name="looks-button">
                        <G.Button variant="primary" onPress={noop}>Lưu</G.Button>
                        <G.Button variant="border" onPress={noop}>Huỷ</G.Button>
                        <G.Button variant="danger" onPress={noop}>Xoá</G.Button>
                        <G.Button variant="link" onPress={noop}>Để sau</G.Button>
                    </Row>
                </State>
                <State label="IconButton: primary, border, danger, link, link active, the row ... (40)" direction="column">
                    <Row name="looks-icon">
                        <G.IconButton variant="primary" source={BellGlyph} label="Thông báo" />
                        <G.IconButton variant="border" source={BellGlyph} label="Thông báo" />
                        <G.IconButton variant="danger" glyph="close" label="Gỡ" />
                        <G.IconButton variant="link" glyph="upload" label="Tải lên" />
                        <G.IconButton variant="link" source={SettingsGlyph} label="Cài đặt" isActive />
                        <G.IconButton variant="link" glyph="pencil" label="Sửa" isDisabled />
                        <RowMore label="Thêm thao tác" />
                    </Row>
                </State>
                <State label="link, a tight spot: a row's ..., an explorer head, inside the composer, same-kind icon actions side by side" direction="column">
                    <div data-story-link-placement="tight" style={{ display: "grid", gap: "0.75rem", inlineSize: "min(100%, 32rem)" }}>
                        <G.Section kind="list" title="Tệp" items={[{ id: "a", title: "Bảng giá.md", menu: { label: "Thêm thao tác: Bảng giá.md", entries: [{ id: "rename", label: "Đổi tên" }] } }]} empty={null} />
                        <Row name="explorer-head">
                            <G.Text role="label.item">Kho kiến thức</G.Text>
                            <G.IconButton variant="link" glyph="upload" label="Tải lên" />
                            <G.IconButton variant="link" glyph="plus" label="Ghi chú mới" />
                        </Row>
                        <G.Textarea id="link-composer" name="message" label="Tin nhắn" isLabelHidden placeholder="Nhập tin nhắn" startAction={{ glyph: "attach", label: "Đính kèm", onPress: noop }} />
                    </div>
                </State>
                <State label="border or primary, an open spot: page header actions, a dialog footer, an empty state's call, a row action to take now" direction="column">
                    <Row name="open-spots">
                        <G.Button variant="border" onPress={noop}>Nhập tài liệu</G.Button>
                        <G.Button variant="border" onPress={noop}>Huỷ</G.Button>
                        <G.Button variant="primary" onPress={noop}>Lưu</G.Button>
                        <G.Button variant="border" onPress={noop}>Sửa</G.Button>
                    </Row>
                </State>
            </Matrix>
        </G.GrammarRoot>
    ),
}
