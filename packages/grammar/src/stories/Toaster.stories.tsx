import type { Meta, StoryObj } from "@storybook/react-vite"
import { expect, waitFor } from "storybook/test"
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

const OverOverlay = () => {
    const [queue] = useState(() => {
        const one = G.createToastQueue()
        one.add({ title: "Đã sao chép khóa", tone: "affirmative", timeout: 0 })
        return one
    })
    return (
        <>
            <G.Drawer
                placement="bottom"
                title="Khóa truy cập mới"
                description="Khóa chỉ hiện một lần. Hãy lưu lại trước khi đóng."
                isOpen
                onOpenChange={noop}
                closeLabel="Đóng"
                footer={<G.Button variant="primary" onPress={noop}>Tôi đã lưu khóa</G.Button>}
            >
                <G.CopyField masked label="Khóa" lastFour="4387" onCopy={() => "key_example_4387"} copyLabel="Sao chép" copiedLabel="Đã sao chép" copyErrorLabel="Chưa sao chép được" />
            </G.Drawer>
            <G.Toaster label="Thông báo hệ thống" dismissLabel="Bỏ thông báo" queue={queue} />
        </>
    )
}

/** A toast while a sheet is open (0.64.125): on a phone it stands at the top, so the sheet's commands stay free. */
export const OverAnOpenSheet: Story = {
    render: () => <OverOverlay />,
    play: async () => {
        await waitFor(() => expect(document.querySelector("[data-grammar-overlay-backdrop] .starci-core-overlay-footer")).not.toBeNull())
        await new Promise((resolve) => setTimeout(resolve, 600))
        const footer = document.querySelector("[data-grammar-overlay-backdrop] .starci-core-overlay-footer")?.getBoundingClientRect()
        const toast = document.querySelector(".starci-core-toast")?.getBoundingClientRect()
        if (footer === undefined || toast === undefined) throw new Error("the dialog or the toast is not drawn")
        const overlaps = toast.left < footer.right && toast.right > footer.left && toast.top < footer.bottom && toast.bottom > footer.top
        // a phone only: on a desktop the toast keeps its corner
        if (window.innerWidth <= 640) await expect(overlaps).toBe(false)
    },
}
