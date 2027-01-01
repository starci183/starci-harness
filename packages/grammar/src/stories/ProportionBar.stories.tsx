import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State, noop } from "./fixtures.js"

const meta: Meta = { title: "Navigation & Data/ProportionBar" }
export default meta
type Story = StoryObj

const parts: ReadonlyArray<G.ProportionBarPart> = [
    { id: "paid", label: "Đã thu đúng hạn", value: 64, valueLabel: "64 triệu", tone: "success" },
    { id: "pending", label: "Sắp đến hạn", value: 22, valueLabel: "22 triệu", tone: "warning" },
    { id: "overdue", label: "Quá hạn", value: 14, valueLabel: "14 triệu", tone: "danger" },
]

const failure: G.ErrorData = {
    message: "Không tải được cơ cấu công nợ",
    description: "Thử tải lại dữ liệu tổng hợp.",
    actionLabel: "Thử lại",
    onAction: noop,
}

/** Default and size variants (`sm`, `md`, `lg`) with semantic tones and real figures. */
export const Sizes: Story = {
    render: () => (
        <Matrix maxWidth={640}>
            <State label="Default (md, 8px)" direction="column">
                <G.ProportionBar label="Công nợ theo trạng thái" parts={parts} empty={<G.EmptyNotice message="Chưa có công nợ" />} />
            </State>
            <State label="Small (sm, 4px)" direction="column">
                <G.ProportionBar label="Công nợ cỡ nhỏ" parts={parts} size="sm" empty={<G.EmptyNotice message="Chưa có công nợ" />} />
            </State>
            <State label="Large (lg, 12px)" direction="column">
                <G.ProportionBar label="Công nợ cỡ lớn" parts={parts} size="lg" empty={<G.EmptyNotice message="Chưa có công nợ" />} />
            </State>
        </Matrix>
    ),
}

/** Empty and error states. */
export const EmptyAndError: Story = {
    render: () => (
        <Matrix maxWidth={640}>
            <State label="Empty" direction="column">
                <G.ProportionBar label="Công nợ trống" parts={[]} empty={<G.EmptyNotice message="Chưa có công nợ trong kỳ này" />} />
            </State>
            <State label="Error" direction="column">
                <G.ProportionBar label="Công nợ lỗi" parts={parts} error={failure} empty={<G.EmptyNotice message="Trống" />} />
            </State>
        </Matrix>
    ),
}

/** Loading is grey and keeps the box of the bar it stands for: the parts it was given, or three rows when it knows none. */
export const Loading: Story = {
    render: () => (
        <Matrix maxWidth={640}>
            <State label="Ready" direction="column">
                <G.ProportionBar label="Công nợ" parts={parts} total={120} rest={{ label: "Chưa xuất hoá đơn", valueLabel: "20 triệu" }} empty={<G.EmptyNotice message="Trống" />} />
            </State>
            <State label="Loading, its parts known" direction="column">
                <G.ProportionBar label="Công nợ đang tải" parts={parts} total={120} rest={{ label: "Chưa xuất hoá đơn", valueLabel: "20 triệu" }} isLoading empty={<G.EmptyNotice message="Trống" />} />
            </State>
            <State label="Loading, no part known" direction="column">
                <G.ProportionBar label="Công nợ chưa biết" parts={[]} isLoading empty={<G.EmptyNotice message="Trống" />} />
            </State>
        </Matrix>
    ),
}

const used: ReadonlyArray<G.ProportionBarPart> = [
    { id: "files", label: "Tệp", value: 30, valueLabel: "3 GB", tone: "accent" },
    { id: "runs", label: "Lịch sử chạy", value: 10, valueLabel: "1 GB", tone: "info" },
]

/** Parts of a known whole (`total`): they fill their share, what is left stays the empty track and `rest` names it. A total under the sum, or none, is a full bar. */
export const OfATotal: Story = {
    render: () => (
        <Matrix maxWidth={640}>
            <State label="40 of 100" direction="column">
                <G.ProportionBar label="Dung lượng" parts={used} total={100} rest={{ label: "Còn trống", valueLabel: "6 GB" }} empty="Trống" />
            </State>
            <State label="Over the total" direction="column">
                <G.ProportionBar label="Vượt dung lượng" parts={used} total={20} rest={{ label: "Còn trống" }} empty="Trống" />
            </State>
            <State label="No total" direction="column">
                <G.ProportionBar label="Không có tổng" parts={used} empty="Trống" />
            </State>
            <State label="Nothing used" direction="column">
                <G.ProportionBar label="Chưa dùng" parts={[]} total={100} rest={{ label: "Còn trống", valueLabel: "10 GB" }} empty="Trống" />
            </State>
        </Matrix>
    ),
    play: async ({ canvasElement }) => {
        const bars = [...canvasElement.querySelectorAll<HTMLElement>('[data-component="ProportionBar"]')]
        const wanted = [{ share: 0.4, rows: 3 }, { share: 1, rows: 2 }, { share: 1, rows: 2 }, { share: 0, rows: 1 }]
        if (bars.length !== wanted.length) throw new Error(`Expected ${String(wanted.length)} bars, got ${String(bars.length)}`)
        wanted.forEach(({ share, rows }, index) => {
            const bar = bars[index]
            const track = bar?.querySelector<HTMLElement>(".starci-core-proportion-track")
            if (bar === undefined || track == null) throw new Error(`Bar ${String(index)} has no track`)
            const filled = [...track.children].reduce((width, segment) => width + segment.getBoundingClientRect().width, 0) / track.clientWidth
            if (Math.abs(filled - share) > 0.01) throw new Error(`Bar ${String(index)} fills ${filled.toFixed(2)}, expected ${String(share)}`)
            if (bar.querySelectorAll("li").length !== rows) throw new Error(`Bar ${String(index)} has ${String(bar.querySelectorAll("li").length)} legend rows, expected ${String(rows)}`)
        })
        const rest = canvasElement.querySelector<HTMLElement>('[data-grammar-proportion-rest="true"]')
        const track = bars[0]?.querySelector<HTMLElement>(".starci-core-proportion-track")
        if (rest === null || track == null || getComputedStyle(rest).backgroundColor !== getComputedStyle(track).backgroundColor) throw new Error("The rest's dot is not in the track's colour")
    },
}

const disk: ReadonlyArray<G.ProportionBarPart> = [
    { id: "chat", label: "Hội thoại", value: 30, valueLabel: "3 GB", tone: "info" },
    { id: "site", label: "Website", value: 14, valueLabel: "1,4 GB", tone: "accent" },
    { id: "files", label: "Tệp", value: 12, valueLabel: "1,2 GB", tone: "ink" },
    { id: "knowledge", label: "Kiến thức", value: 9, valueLabel: "0,9 GB", tone: "neutral" },
    { id: "other", label: "Khác", value: 6, valueLabel: "0,6 GB", tone: "muted" },
]

/** A whole of many parts none of which is good or bad: the three greys (`ink`, `neutral`, `muted`) stand beside the two hues, so no part reads as a fault. */
export const ManyKinds: Story = {
    render: () => (
        <Matrix maxWidth={640}>
            <State label="Five kinds and what is free" direction="column">
                <G.ProportionBar label="Dung lượng" parts={disk} total={100} rest={{ label: "Còn trống", valueLabel: "2,9 GB" }} empty="Trống" />
            </State>
        </Matrix>
    ),
}
