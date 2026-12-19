import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Leaves/Divider" }
export default meta
type Story = StoryObj

/** Divider states: horizontal decorative, labelled divider, and vertical divider between inline items. */
export const States: Story = {
    render: () => (
        <Matrix>
            <State label="Horizontal and labelled" direction="column">
                <G.Stack gap="row">
                    <G.Text>Phần trên của danh sách phê duyệt</G.Text>
                    <G.Divider />
                    <G.Text>Phần dưới sau đường phân tách</G.Text>
                    <G.Divider label="Hoặc tiếp tục bằng" />
                    <G.Text tone="muted">Đăng nhập bằng tài khoản doanh nghiệp</G.Text>
                </G.Stack>
            </State>
            <State label="Vertical orientation" direction="row">
                <G.Cluster gap="row" align="center">
                    <G.Text>Chi nhánh Hà Nội</G.Text>
                    <G.Divider orientation="vertical" />
                    <G.Text>Chi nhánh TP.HCM</G.Text>
                </G.Cluster>
            </State>
        </Matrix>
    ),
}
