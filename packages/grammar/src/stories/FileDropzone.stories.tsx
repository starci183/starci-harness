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

const logo = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#0a8f63"/><path d="M32 28h10v17h16V28h10v44H58V55H42v17H32z" fill="#fff"/></svg>')}`

const words = { choose: "Chọn ảnh", drop: "Thả vào đây", change: "Đổi", uploading: (percent: number) => `Đang tải ${percent}%`, retry: "Thử lại" }

/**
 * One image: the frame is the drop zone. Idle, uploading, done (press to change), failed with a retry, disabled and loading; drag a
 * file over a frame for the drag-over state. On a touch phone the caption only says "choose an image".
 */
export const OneImage: Story = {
    render: () => (
        <G.SurfaceCard>
            <G.Cluster gap="row" align="start">
                <G.FileDropzone label="Logo" isLabelHidden prompt="Thêm logo" description="PNG, SVG, tới 1 MB" image={{ alt: "Logo", labels: words }} />
                <G.FileDropzone label="Logo đang tải" isLabelHidden prompt="Thêm logo" image={{ alt: "Logo mới", src: logo, progress: 62, labels: words }} />
                <G.FileDropzone label="Logo đã có" isLabelHidden prompt="Bấm để đổi" image={{ alt: "Logo Hoa Mộc", src: logo, labels: words }} />
                <G.FileDropzone label="Logo lỗi" isLabelHidden prompt="Thêm logo" errorMessage="Tệp lớn hơn 1 MB." image={{ alt: "Logo", onRetry: () => undefined, labels: words }} />
                <G.FileDropzone label="Logo đã khoá" isLabelHidden prompt="Không đổi được" isDisabled image={{ alt: "Logo Hoa Mộc", src: logo, labels: words }} />
                <G.FileDropzone label="Ảnh đại diện" isLabelHidden prompt="Thêm ảnh" isLoading image={{ alt: "Ảnh đại diện" }} />
            </G.Cluster>
        </G.SurfaceCard>
    ),
}

/**
 * The small frame (`size: "sm"`, 96) for an optional picture beside other fields: its words stand beside it at every width, a phone too, and take the pill's place.
 */
export const SmallImage: Story = {
    render: () => (
        <G.SurfaceCard>
            <G.Stack gap="section">
                <G.Input id="group-name" name="group-name" label="Tên nhóm" />
                <G.FileDropzone label="Ảnh nhóm" prompt="Thêm ảnh" description="Không bắt buộc" image={{ alt: "Ảnh nhóm", size: "sm", labels: words }} />
                <G.FileDropzone label="Ảnh đang tải" prompt="Thêm ảnh" image={{ alt: "Ảnh mới", size: "sm", src: logo, progress: 62, labels: words }} />
                <G.Cluster gap="inline">
                    <G.FileDropzone label="Ảnh đã có" prompt="Bấm để đổi" image={{ alt: "Ảnh nhóm", size: "sm", src: logo, labels: words }} />
                    <G.Button variant="border">Bỏ ảnh</G.Button>
                </G.Cluster>
                <G.FileDropzone label="Ảnh lỗi" prompt="Thêm ảnh" errorMessage="Tệp lớn hơn 1 MB." image={{ alt: "Ảnh nhóm", size: "sm", onRetry: () => undefined, labels: words }} />
                <G.FileDropzone label="Ảnh nhóm" prompt="Thêm ảnh" isLoading image={{ alt: "Ảnh nhóm", size: "sm" }} />
            </G.Stack>
        </G.SurfaceCard>
    ),
}
