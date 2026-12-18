import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, SettingsGlyph, State, UserGlyph } from "./fixtures.js"

const meta: Meta = { title: "Leaves/IconTile" }
export default meta
type Story = StoryObj

/** All built-in tones on the default row size (40px round soft plate). */
export const Tones: Story = {
    render: () => (
        <Matrix maxWidth={640}>
            <State label="Built-in tones (row size, 40px)">
                <G.IconTile source={UserGlyph} tone="neutral" ariaLabel="Khách hàng" />
                <G.IconTile source={UserGlyph} tone="accent" ariaLabel="Thương hiệu" />
                <G.IconTile source={SettingsGlyph} tone="info" ariaLabel="Thông tin hệ thống" />
                <G.IconTile source={SettingsGlyph} tone="success" ariaLabel="Hoàn tất" />
                <G.IconTile source={SettingsGlyph} tone="warning" ariaLabel="Cần kiểm tra" />
                <G.IconTile source={SettingsGlyph} tone="danger" ariaLabel="Lỗi kết nối" />
            </State>
        </Matrix>
    ),
}

/** Size ladder: item (20px), row (40px), and head (48px), plus step progress tiles. */
export const SizesAndSteps: Story = {
    render: () => (
        <Matrix maxWidth={640}>
            <State label="Sizes: item (20px), row (40px), head (48px)">
                <G.IconTile source={SettingsGlyph} tone="info" size="item" ariaLabel="Mục nhỏ" />
                <G.IconTile source={SettingsGlyph} tone="info" size="row" ariaLabel="Hàng danh sách" />
                <G.IconTile source={SettingsGlyph} tone="info" size="head" ariaLabel="Đầu trang" />
            </State>
            <State label="Step tiles (done, current, todo)">
                <G.IconTile step={1} progress="done" ariaLabel="Bước 1 đã xong" />
                <G.IconTile step={2} progress="current" ariaLabel="Bước 2 đang làm" />
                <G.IconTile step={3} progress="todo" ariaLabel="Bước 3 chưa bắt đầu" />
            </State>
            <State label="Workflow activity states">
                <G.IconTile source={SettingsGlyph} activity="running" ariaLabel="Đang chạy" />
                <G.IconTile source={SettingsGlyph} activity="needsYou" ariaLabel="Chờ bạn duyệt" />
                <G.IconTile source={SettingsGlyph} activity="done" ariaLabel="Hoàn tất" />
                <G.IconTile source={SettingsGlyph} activity="error" ariaLabel="Lỗi thực thi" />
            </State>
        </Matrix>
    ),
}

/** Skeleton loading state keeps the exact round plate geometry at every size. */
export const Loading: Story = {
    render: () => (
        <Matrix maxWidth={640}>
            <State label="Loading (item, row, head)">
                <G.IconTile source={UserGlyph} size="item" isLoading />
                <G.IconTile source={UserGlyph} size="row" isLoading />
                <G.IconTile source={UserGlyph} size="head" isLoading />
            </State>
        </Matrix>
    ),
}
