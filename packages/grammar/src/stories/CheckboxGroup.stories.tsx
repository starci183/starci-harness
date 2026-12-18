import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Forms/Checkbox group" }
export default meta
type Story = StoryObj

const CHANNEL_OPTIONS = [
    { value: "zalo", label: "Zalo OA", description: "Nhận và phản hồi tin nhắn khách hàng trực tiếp." },
    { value: "email", label: "Email hỗ trợ", description: "Tự động phân loại yêu cầu theo phòng ban." },
    { value: "web", label: "Cổng khách hàng", description: "Đồng bộ trạng thái đơn hàng theo thời gian thực." },
] as const

/** CheckboxGroup states: default with descriptions, horizontal, error state, disabled, and loading. */
export const States: Story = {
    render: () => (
        <Matrix>
            <State label="Vertical with descriptions" direction="column">
                <G.CheckboxGroup
                    name="channels"
                    label="Kênh tiếp nhận tự động"
                    description="Chọn ít nhất một kênh để trợ lý gom yêu cầu vào hàng đợi chung."
                    options={CHANNEL_OPTIONS}
                    defaultValue={["zalo", "email"]}
                />
            </State>
            <State label="Horizontal, invalid, loading" direction="column">
                <G.CheckboxGroup
                    name="days"
                    label="Ngày gửi báo cáo"
                    orientation="horizontal"
                    options={[
                        { value: "mon", label: "Thứ 2" },
                        { value: "wed", label: "Thứ 4" },
                        { value: "fri", label: "Thứ 6" },
                    ]}
                    defaultValue={["mon", "fri"]}
                />
                <G.CheckboxGroup
                    name="required-channels"
                    label="Kênh bắt buộc"
                    options={CHANNEL_OPTIONS}
                    errorMessage="Vui lòng chọn ít nhất một kênh hoạt động."
                />
                <G.CheckboxGroup
                    name="loading-channels"
                    label="Đang tải danh sách kênh"
                    options={CHANNEL_OPTIONS}
                    isLoading
                />
            </State>
        </Matrix>
    ),
}
