import type { Meta, StoryObj } from "@storybook/react-vite"
import { useEffect } from "react"
import * as G from "../common/index.js"
import { noop } from "./fixtures.js"

const meta: Meta = {
    title: "Overlays/ToastStack",
    parameters: { grammar: { minHeight: "34rem" } },
}
export default meta
type Story = StoryObj

const ToastStackHarness = () => {
    useEffect(() => {
        G.stackToast.clear()
        G.stackToast.show({ title: "Đã đồng bộ 24 đơn hàng mới", tone: "affirmative", timeout: 0 })
        G.stackToast.show({ title: "Đang kiểm tra kết nối máy in hoá đơn", tone: "pending", timeout: 0 })
        return () => G.stackToast.clear()
    }, [])

    const triggerUpdate = () => {
        const id = G.stackToast.show({ title: "Đang kiểm tra kết nối", tone: "pending" })
        setTimeout(() => {
            G.stackToast.update(id, { title: "Kết nối hoạt động ổn định", meta: "Phản hồi 118 ms", tone: "affirmative" })
        }, 800)
    }

    return (
        <G.Cluster gap="inline">
            <G.Button variant="border" onPress={triggerUpdate}>Kiểm tra kết nối</G.Button>
            <G.Button variant="border" onPress={() => G.stackToast.show({ title: "Không thể gửi tin nhắn", tone: "negative", action: { label: "Thử lại", onAction: noop } })}>Báo lỗi</G.Button>
            <G.Button variant="border" onPress={() => G.stackToast.clear()}>Xoá tất cả</G.Button>
            <G.ToastStack label="Thông báo" dismissLabel="Đóng" moreLabel={(count) => `+${String(count)} thông báo`} />
        </G.Cluster>
    )
}

/** Imperative `stackToast` host showing live affirmative and pending toasts plus update/error controls. */
export const Default: Story = {
    render: () => <ToastStackHarness />,
}
