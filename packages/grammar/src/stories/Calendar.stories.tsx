import type { Meta, StoryObj } from "@storybook/react-vite"
import { parseDate } from "@internationalized/date"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Forms/Calendar" }
export default meta
type Story = StoryObj

const NOV_12 = parseDate("2026-11-12")
const NOV_15 = parseDate("2026-11-15")

/** Standalone month calendar: fit vs fill width, unavailable dates with reason, disabled, and loading. */
export const States: Story = {
    render: () => (
        <Matrix>
            <State label="Default (fit, Vietnamese locale, Monday first)" direction="column">
                <G.Calendar
                    label="Ngày giao hàng"
                    defaultValue={NOV_12}
                    locale="vi-VN"
                    previousLabel="Tháng trước"
                    nextLabel="Tháng sau"
                    isDateUnavailable={(date) => date.compare(NOV_15) === 0}
                    unavailableReason={(date) => (date.compare(NOV_15) === 0 ? "Đã kín lịch giao" : undefined)}
                />
            </State>
            <State label="Fill width" direction="column">
                <G.Calendar
                    label="Delivery date"
                    defaultValue={NOV_12}
                    width="fill"
                    previousLabel="Previous month"
                    nextLabel="Next month"
                />
            </State>
            <State label="Disabled and loading" direction="row">
                <G.Calendar
                    label="Archived schedule"
                    defaultValue={NOV_12}
                    isDisabled
                    previousLabel="Previous month"
                    nextLabel="Next month"
                />
                <G.Calendar
                    label="Loading schedule"
                    defaultValue={NOV_12}
                    isLoading
                    previousLabel="Previous month"
                    nextLabel="Next month"
                />
            </State>
        </Matrix>
    ),
}
