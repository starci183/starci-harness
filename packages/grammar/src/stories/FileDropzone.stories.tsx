import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Forms/File dropzone" }
export default meta
type Story = StoryObj

/** FileDropzone states: ready with accept hint, invalid error message, disabled, and loading parity. */
export const States: Story = {
    render: () => (
        <Matrix>
            <State label="Ready and invalid" direction="column">
                <G.FileDropzone
                    name="invoice"
                    label="Chứng từ đính kèm"
                    description="Hỗ trợ tệp PDF hoặc ảnh chụp hóa đơn tối đa 10 MB."
                    accept=".pdf,image/*"
                    multiple
                    prompt="Kéo thả tệp vào đây hoặc bấm để chọn từ máy tính"
                />
                <G.FileDropzone
                    name="contract"
                    label="Hợp đồng đã ký"
                    accept=".pdf"
                    prompt="Chọn tệp PDF hợp đồng"
                    errorMessage="Vui lòng đính kèm bản sao hợp đồng trước khi gửi duyệt."
                />
            </State>
            <State label="Disabled and loading" direction="column">
                <G.FileDropzone
                    name="locked"
                    label="Hồ sơ đã khóa"
                    prompt="Không thể tải thêm tệp sau khi kỳ kế toán đóng"
                    isDisabled
                />
                <G.FileDropzone
                    name="loading-files"
                    label="Đang kiểm tra dung lượng kho"
                    prompt="Kéo thả tệp vào đây"
                    isLoading
                />
            </State>
        </Matrix>
    ),
}
