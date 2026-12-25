import type { Meta, StoryObj } from "@storybook/react-vite"
import { useState } from "react"
import * as G from "../common/index.js"
import { BellGlyph, FilterGlyph, SettingsGlyph, UploadGlyph, noop } from "./fixtures.js"

/**
 * THE CONTROL SIZE ON A PHONE (contexts/grammar/token/size.yaml): on a touch screen, or at most 40rem wide, every control is 44 tall, and an icon button 44
 * square; on a desk it is 40. Each story is one place where controls stand together: look at it at 390 and at 1280, in both families, light and dark.
 */
const meta: Meta = { title: "Leaves/Control size on a phone" }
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
