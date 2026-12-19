import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Forms/Checkbox" }
export default meta
type Story = StoryObj

/** Checkbox states: unchecked, selected, indeterminate, with description, disabled, invalid, and loading. */
export const States: Story = {
    render: () => (
        <Matrix>
            <State label="Unchecked, selected, indeterminate" direction="column">
                <G.Checkbox name="notify" label="Gửi thông báo qua email khi đơn hoàn tất" />
                <G.Checkbox
                    name="audit"
                    label="Lưu bản sao chứng từ vào kho hồ sơ"
                    description="Mọi phê duyệt sẽ được gắn dấu thời gian và người ký."
                    defaultSelected
                />
                <G.Checkbox name="partial" label="Chọn tất cả chi nhánh đang hoạt động" isIndeterminate />
            </State>
            <State label="Disabled, invalid, loading" direction="column">
                <G.Checkbox name="disabled" label="Khóa sổ tự động cuối tháng" defaultSelected isDisabled />
                <G.Checkbox
                    name="terms"
                    label="Tôi xác nhận đã kiểm tra số liệu trước khi phát hành"
                    errorMessage="Cần xác nhận trước khi gửi phê duyệt."
                />
                <G.Checkbox name="loading" label="Đồng bộ trạng thái quyền truy cập" isLoading />
            </State>
        </Matrix>
    ),
}
