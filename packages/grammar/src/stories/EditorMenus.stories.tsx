import { useState } from "react"
import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State, noop } from "./fixtures.js"

const meta: Meta = { title: "Overlays/EditorMenus" }
export default meta
type Story = StoryObj

const BLOCK_SUGGESTIONS: readonly G.CaretMenuItem[] = [
    { id: "h2", label: "Tiêu đề mục", description: "Phân tách phần chính trong ghi chú vận hành" },
    { id: "check", label: "Danh sách kiểm tra", description: "Các đầu việc cần đánh dấu hoàn thành theo ca" },
    { id: "note", label: "Liên kết ghi chú", description: "Trỏ tới tài liệu quy trình hoặc biên bản họp" },
    { id: "record", label: "Nhắc hồ sơ nghiệp vụ", description: "Gắn trực tiếp đơn hàng, khách hàng hoặc phiếu duyệt" },
]

/** CaretMenu in active suggestion, loading and empty states (slash commands, note links, mentions). */
export const CaretMenuStates: Story = {
    render: () => {
        const [activeId, setActiveId] = useState<string>("check")
        return (
            <Matrix maxWidth={860}>
                <State label="Active caret suggestion menu" direction="column">
                    <G.CaretMenu
                        label="Chèn khối nội dung"
                        isOpen
                        items={BLOCK_SUGGESTIONS}
                        activeId={activeId}
                        onSelect={setActiveId}
                    />
                </State>
                <State label="Loading suggestions" direction="column">
                    <G.CaretMenu
                        label="Đang tìm ghi chú"
                        isOpen
                        items={[]}
                        isLoading
                        onSelect={noop}
                    />
                </State>
                <State label="Empty search result" direction="column">
                    <G.CaretMenu
                        label="Kết quả tìm kiếm thẻ"
                        isOpen
                        items={[]}
                        emptyContent="Không tìm thấy ghi chú hoặc thẻ phù hợp."
                        onSelect={noop}
                    />
                </State>
            </Matrix>
        )
    },
    play: async ({ canvasElement }) => {
        const menus = canvasElement.querySelectorAll<HTMLElement>('[data-component="CaretMenu"]')
        if (menus.length < 3) throw new Error(`Expected 3 CaretMenu instances, got ${String(menus.length)}`)
        const first = menus[0]
        if (first === undefined) throw new Error("Missing first CaretMenu")
        if (first.querySelector('[data-component="ListBox"]') === null) {
            throw new Error("CaretMenu must compose ListBox")
        }
    },
}

const SelectionToolbarDemo = () => {
    const [activeMarks, setActiveMarks] = useState<ReadonlySet<string>>(() => new Set(["bold", "link"]))
    const [promptOpen, setPromptOpen] = useState<boolean>(false)
    const [href, setHref] = useState<string>("https://docs.nivo.vn/quy-trinh-duyet")

    const toggle = (id: string): void => {
        setActiveMarks((prev) => {
            const next = new Set(prev)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })
    }

    const actions: readonly G.SelectionToolbarAction[] = [
        { id: "bold", label: "In đậm", glyph: "pencil", isActive: activeMarks.has("bold"), onPress: () => toggle("bold") },
        { id: "link", label: "Chỉnh liên kết", glyph: "send", isActive: activeMarks.has("link"), onPress: () => setPromptOpen(true) },
        { id: "more", label: "Thêm định dạng", glyph: "more", isActive: activeMarks.has("more"), onPress: () => toggle("more") },
    ]

    return (
        <G.SelectionToolbar
            label="Thanh định dạng vùng chọn"
            isOpen
            actions={actions}
            {...(promptOpen
                ? {
                    inlinePrompt: {
                        label: "Địa chỉ liên kết",
                        value: href,
                        onValueChange: setHref,
                        submitLabel: "Áp dụng liên kết",
                        onSubmit: () => setPromptOpen(false),
                        removeLabel: "Gỡ liên kết",
                        onRemove: () => {
                            setHref("")
                            setPromptOpen(false)
                        },
                        onCancel: () => setPromptOpen(false),
                    },
                }
                : {})}
        />
    )
}

/** SelectionToolbar in both action-bar mode and inline link-prompt mode. */
export const SelectionToolbarStates: Story = {
    render: () => (
        <Matrix maxWidth={720}>
            <State label="Formatting actions (interactive toggles and link prompt)" direction="column">
                <SelectionToolbarDemo />
            </State>
            <State label="Inline link prompt active" direction="column">
                <G.SelectionToolbar
                    label="Chỉnh sửa liên kết vùng chọn"
                    isOpen
                    actions={[]}
                    inlinePrompt={{
                        label: "Dán địa chỉ liên kết",
                        value: "https://app.nivo.vn/vault/quy-trinh-nhap-kho",
                        onValueChange: noop,
                        submitLabel: "Lưu liên kết",
                        onSubmit: noop,
                        removeLabel: "Xoá liên kết",
                        onRemove: noop,
                    }}
                />
            </State>
        </Matrix>
    ),
    play: async ({ canvasElement }) => {
        const toolbars = canvasElement.querySelectorAll<HTMLElement>('[data-component="SelectionToolbar"]')
        if (toolbars.length < 2) throw new Error(`Expected 2 SelectionToolbar instances, got ${String(toolbars.length)}`)
        if (toolbars[0]?.getAttribute("role") !== "toolbar") {
            throw new Error("SelectionToolbar must carry role=toolbar")
        }
        if (toolbars[1]?.getAttribute("data-grammar-selection-toolbar-mode") !== "prompt") {
            throw new Error("Inline prompt SelectionToolbar must stamp mode=prompt")
        }
    },
}

/** Foreign theme: HeroUI tokens alone repaint both floating editor overlays. */
export const ForeignTheme: Story = {
    render: () => (
        <G.BrandTheme accent="#7c3aed" scope="subtree">
            <Matrix maxWidth={760}>
                <State label="Unrelated violet accent via BrandTheme" direction="column">
                    <G.Stack gap="row">
                        <SelectionToolbarDemo />
                        <G.CaretMenu
                            label="Chèn khối nội dung"
                            isOpen
                            items={BLOCK_SUGGESTIONS}
                            activeId="h2"
                            onSelect={noop}
                        />
                    </G.Stack>
                </State>
            </Matrix>
        </G.BrandTheme>
    ),
}
