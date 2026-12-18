import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Frames/Grammar root" }
export default meta
type Story = StoryObj

/** GrammarRoot hosting content with router hooks wired for links and overlays. */
export const States: Story = {
    render: () => (
        <Matrix>
            <State label="Root container with navigation hook" direction="column">
                <G.GrammarRoot navigate={() => undefined} useHref={(path) => path}>
                    <G.SurfaceCard label="Không gian làm việc">
                        <G.Stack gap="row">
                            <G.Text>Mọi overlay, toast và điều hướng khách đều bám vào một GrammarRoot duy nhất.</G.Text>
                            <G.Cluster gap="inline">
                                <G.Button variant="primary">Mở bảng điều khiển</G.Button>
                                <G.Link href="/settings">Cài đặt hệ thống</G.Link>
                            </G.Cluster>
                        </G.Stack>
                    </G.SurfaceCard>
                </G.GrammarRoot>
            </State>
        </Matrix>
    ),
}
