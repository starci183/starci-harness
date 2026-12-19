import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Compositions/Choice card" }
export default meta
type Story = StoryObj

const noop = () => undefined

const OPTIONS = [
    { value: "today", label: "Gửi ngay hôm nay", hint: "Trước 17:00" },
    { value: "tomorrow", label: "Hẹn sáng mai", hint: "08:30" },
    { value: "draft", label: "Lưu nháp để duyệt lại" },
    { value: "cancel", label: "Hủy chiến dịch", isDestructive: true },
] as const

/** ChoiceCard states: ready with other option, pending choice, chosen settled state, and disabled. */
export const States: Story = {
    render: () => (
        <Matrix>
            <State label="Ready with other option" direction="column">
                <G.ChoiceCard
                    question="Bạn muốn xử lý chiến dịch gửi khách cũ như thế nào?"
                    options={OPTIONS}
                    other={{ label: "Chọn khung giờ khác", onPress: noop }}
                    onChoose={noop}
                />
            </State>
            <State label="Chosen and disabled" direction="column">
                <G.ChoiceCard
                    question="Bạn muốn xử lý chiến dịch gửi khách cũ như thế nào?"
                    options={OPTIONS}
                    chosen="today"
                    onChoose={noop}
                />
                <G.ChoiceCard
                    question="Quyết định đã khóa sau khi chạy"
                    options={OPTIONS}
                    isDisabled
                    onChoose={noop}
                />
            </State>
        </Matrix>
    ),
}
