import type { Meta, StoryObj } from "@storybook/react-vite"
import { useState } from "react"
import * as G from "../common/index.js"
import { noop } from "./fixtures.js"

const meta: Meta = {
    title: "Overlays/Toaster",
    parameters: { grammar: { minHeight: "34rem" } },
}
export default meta
type Story = StoryObj

const createSampleQueue = () => {
    const queue = G.createToastQueue()
    queue.add({ title: "Đã sao chép liên kết chia sẻ", tone: "informative", timeout: 0 })
    queue.add({ title: "Đã lưu cấu hình cửa hàng", tone: "affirmative", timeout: 0 })
    queue.add({ title: "Sắp hết dung lượng lưu trữ", description: "Đã sử dụng 90% hạn mức gói hiện tại.", tone: "cautionary", timeout: 0 })
    queue.add({ title: "Đã kích hoạt lại kênh Zalo OA", tone: "affirmative", timeout: 0 })
    queue.add({ title: "Nhà cung cấp từ chối thao tác này", description: "Vui lòng kiểm tra lại quyền truy cập.", tone: "negative", action: { label: "Thử lại", onAction: noop } })
    return queue
}

const ToasterHarness = ({ placement = "bottom-end" }: { readonly placement?: "bottom-end" | "top-end" }) => {
    const [queue] = useState(createSampleQueue)
    return (
        <G.Cluster gap="inline">
            <G.Button variant="border" onPress={() => queue.add({ title: "Đã tạo lời nhắc mới", tone: "informative" })}>Thêm thông báo</G.Button>
            <G.Button variant="border" onPress={() => queue.clear()}>Xoá tất cả</G.Button>
            <G.Toaster
                label="Thông báo hệ thống"
                dismissLabel="Đóng"
                moreLabel={(count) => `+${String(count)} thông báo`}
                queue={queue}
                placement={placement}
            />
        </G.Cluster>
    )
}

/** Five queued toasts: three visible with newest at the bottom, two folded into the `+N` overflow row. */
export const Default: Story = {
    render: () => <ToasterHarness />,
}

/** Top-end placement for pages with fixed bottom toolbars. */
export const TopEnd: Story = {
    render: () => <ToasterHarness placement="top-end" />,
}
