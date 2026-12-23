import type { Meta, StoryObj } from "@storybook/react-vite"
import { expect } from "storybook/test"
import * as G from "../common/index.js"
import { Matrix, State, noop } from "./fixtures.js"

const meta: Meta = { title: "Navigation & Data/ScheduleGrid" }
export default meta
type Story = StoryObj

const columns: ReadonlyArray<G.ScheduleColumn> = [
    { id: "mon", label: "Thứ 2", description: "16/12" },
    { id: "tue", label: "Thứ 3", description: "17/12" },
    { id: "wed", label: "Thứ 4", description: "18/12", isCurrent: true },
    { id: "thu", label: "Thứ 5", description: "19/12" },
]

const rows: ReadonlyArray<G.ScheduleRow> = [
    { id: "09", label: "09:00" },
    { id: "11", label: "11:00" },
    { id: "14", label: "14:00" },
]

const items: ReadonlyArray<G.ScheduleItem> = [
    { id: "1", row: "09", column: "mon", title: "Chị Mỹ", meta: "Gội dưỡng sinh — Lan", tone: "accent", onPress: noop },
    { id: "2", row: "09", column: "wed", title: "Anh Phong", meta: "Trị liệu vai gáy — Hùng", tone: "success", onPress: noop },
    { id: "5", row: "14", column: "wed", title: "Chị Hà", meta: "Đã thanh toán", tone: "accent", onPress: noop },
    { id: "3", row: "11", column: "tue", title: "Chị Vy", meta: "Chăm sóc da — Phòng 2", tone: "warning", onPress: noop },
    { id: "4", row: "14", column: "thu", title: "Đoàn khách 6 người", meta: "Phòng VIP — Chờ xác nhận", tone: "danger", onPress: noop },
]

const emptyNotice = <G.EmptyNotice message="Chưa có lịch hẹn nào trong tuần này" actionLabel="Tạo lịch hẹn" onAction={noop} />
const failure: G.ErrorData = {
    message: "Không tải được lịch hẹn",
    description: "Kiểm tra kết nối và thử lại.",
    actionLabel: "Thử lại",
    onAction: noop,
}

/** Ready week schedule with current-day highlight and semantic entry tones. */
export const Default: Story = {
    play: async ({ canvasElement }) => {
        // today's column is filled softly: every block in it keeps an edge
        const blocks = canvasElement.querySelectorAll('.starci-core-schedule-cell[data-grammar-current="true"] .starci-core-schedule-item')
        await expect(blocks.length).toBeGreaterThan(1)
        for (const block of blocks) await expect(getComputedStyle(block).boxShadow).toContain("inset")
    },
    render: () => (
        <Matrix>
            <State label="Ready" direction="column">
                <G.ScheduleGrid label="Lịch hẹn tuần 16–19/12" columns={columns} rows={rows} items={items} empty={emptyNotice} />
            </State>
        </Matrix>
    ),
}

/** Empty and error states. */
export const EmptyAndError: Story = {
    render: () => (
        <Matrix>
            <State label="Empty" direction="column">
                <G.ScheduleGrid label="Lịch hẹn trống" columns={columns} rows={rows} items={[]} empty={emptyNotice} />
            </State>
            <State label="Error" direction="column">
                <G.ScheduleGrid label="Lịch hẹn lỗi" columns={columns} rows={rows} items={items} empty={emptyNotice} error={failure} />
            </State>
        </Matrix>
    ),
}

/** Loading state keeps column and row headings real while entries shimmer. */
export const Loading: Story = {
    render: () => (
        <Matrix>
            <State label="Loading" direction="column">
                <G.ScheduleGrid label="Lịch hẹn đang tải" columns={columns} rows={rows} items={[]} empty={emptyNotice} isLoading />
            </State>
        </Matrix>
    ),
}
