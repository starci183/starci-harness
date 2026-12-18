import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Catalog/WorkbenchSlot" }
export default meta
type Story = StoryObj

/** Ready workbench, empty pack notice with fallback and loading state of WorkbenchSlot. */
export const States: Story = {
    render: () => (
        <Matrix maxWidth={760}>
            <State label="Ready workbench" direction="column">
                <G.WorkbenchSlot label="Workbench of Billing Assistant">
                    <G.SurfaceCard>
                        <G.Stack gap="row">
                            <G.Heading level={3}>Daily settlement queue</G.Heading>
                            <G.Text>12 payouts verified and ready for owner approval.</G.Text>
                        </G.Stack>
                    </G.SurfaceCard>
                </G.WorkbenchSlot>
            </State>
            <State label="No custom workbench (with fallback content)" direction="column">
                <G.WorkbenchSlot
                    label="Workbench of Follow-up Assistant"
                    empty={{
                        title: "Trợ lý này chưa có màn hình riêng",
                        description: "Gói cấu hình hiện tại chưa tạo màn hình riêng, nhưng trợ lý vẫn chạy bình thường theo danh sách việc bên dưới.",
                    }}
                >
                    <G.SurfaceCard>
                        <G.Text>Recent completed runs: 18 follow-ups sent today.</G.Text>
                    </G.SurfaceCard>
                </G.WorkbenchSlot>
            </State>
            <State label="Loading" direction="column">
                <G.WorkbenchSlot
                    label="Workbench of Billing Assistant"
                    empty={{ title: "Đang tải màn hình", description: "Đang đọc cấu hình gói trợ lý." }}
                    isLoading
                >
                    <G.Skeleton shape="text" lines={3} />
                </G.WorkbenchSlot>
            </State>
        </Matrix>
    ),
}
