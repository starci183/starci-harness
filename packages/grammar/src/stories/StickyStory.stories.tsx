import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { placeholderImage } from "./fixtures.js"

const meta: Meta = {
    title: "Marketing/StickyStory",
    parameters: { grammar: { minHeight: "160vh" } },
}
export default meta
type Story = StoryObj

const STEPS = [
    { id: "receive", title: "1. Nhận yêu cầu", body: "Khách nhắn hỏi giá hoặc đặt lịch từ bất kỳ kênh nào." },
    { id: "draft", title: "2. Lập đề xuất", body: "Hệ thống tổng hợp tồn kho, đơn giá và soạn sẵn phương án." },
    { id: "approve", title: "3. Người quản lý duyệt", body: "Một chạm để duyệt báo giá hoặc điều chỉnh điều khoản." },
    { id: "done", title: "4. Gửi và theo dõi", body: "Khách nhận báo giá rõ ràng, đội ngũ theo dõi tiến độ trên bảng." },
] as const

const buildSteps = (): readonly [G.StickyStoryStep, G.StickyStoryStep, ...G.StickyStoryStep[]] =>
    STEPS.map((step, index) => ({
        id: step.id,
        content: (
            <G.Stack gap="row">
                <G.Heading level={3}>{step.title}</G.Heading>
                <G.Text>{step.body}</G.Text>
            </G.Stack>
        ),
        panel: <G.Image src={placeholderImage(step.title, 330 + index * 40)} alt={step.title} ratio="4:3" />,
    })) as unknown as readonly [G.StickyStoryStep, G.StickyStoryStep, ...G.StickyStoryStep[]]

/** Default sticky story with pinned visual stage on the end side. */
export const Default: Story = {
    render: () => <G.StickyStory label="Quy trình xử lý yêu cầu" steps={buildSteps()} />,
}

/** Mirrored layout with pinned visual stage on the start side. */
export const StageStart: Story = {
    render: () => <G.StickyStory label="Quy trình xử lý yêu cầu" steps={buildSteps()} stage="start" />,
}
