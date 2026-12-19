import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Leaves/Code" }
export default meta
type Story = StoryObj

/** Inline code token inside prose, standalone, and loading skeleton. */
export const States: Story = {
    render: () => (
        <Matrix>
            <State label="Inline in prose" direction="column">
                <G.Text>
                    Chạy lệnh <G.Code>starci app check --gate lint</G.Code> trước khi đẩy nhánh lên <G.Code>origin/dev</G.Code>.
                </G.Text>
                <G.Text>
                    Biến cấu hình <G.Code>NEXT_PUBLIC_API_URL</G.Code> được đọc một lần trong <G.Code>modules/config</G.Code>.
                </G.Text>
            </State>
            <State label="Loading" direction="row">
                <G.Code isLoading>starci-workspace-id</G.Code>
            </State>
        </Matrix>
    ),
}
