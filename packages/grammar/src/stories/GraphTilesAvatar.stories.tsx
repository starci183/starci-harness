import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { FlowLegend, LogoChip, techIcons } from "../core/ext/graph/index.js"
import { DiagramChipContext } from "../core/diagramChipContext.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Graph/TilesAndAvatarConvergence" }
export default meta
type Story = StoryObj

/** Graph diagram chips and flow legend swatches converge onto IconTile and StatusDotMark with zero duplicate CSS (A14-01). */
export const ConvergedMarks: Story = {
    render: () => (
        <Matrix maxWidth={860}>
            <State label="LogoChip outside a diagram (round IconTile, no cropping)" direction="row">
                <LogoChip icon={techIcons.postgresql} color="#4169e1" />
                <LogoChip icon={techIcons.redis} color="#ff4438" />
                <LogoChip icon={techIcons.docker} color="#2496ed" />
                <LogoChip icon={techIcons.express} color="#111111" plate />
            </State>
            <State label="LogoChip inside DiagramChipContext (IconTile self-stamps data-grammar-in-diagram)" direction="row">
                <DiagramChipContext.Provider value={true}>
                    <LogoChip icon={techIcons.postgresql} color="#4169e1" />
                    <LogoChip icon={techIcons.redis} color="#ff4438" />
                </DiagramChipContext.Provider>
            </State>
            <State label="FlowLegend kind swatches via StatusDotMark (no data-tile-tone)" direction="column">
                <FlowLegend
                    items={[
                        { kind: "trigger", label: "Điểm kích hoạt đơn hàng" },
                        { kind: "action", label: "Tác vụ tự động" },
                        { kind: "ask", label: "Bước duyệt của quản lý" },
                        { status: "done", label: "Đã hoàn tất" },
                        { status: "running", label: "Đang xử lý" },
                    ]}
                    kindTones={{ trigger: "accent", action: "info", ask: "warning" }}
                />
            </State>
            <State label="Agent avatar at ramp size sm (24px, never cropped from outside)" direction="row">
                <G.Cluster gap="inline">
                    <G.Avatar name="Minh Anh" size="sm" />
                    <G.Text role="label.field">Minh Anh (Phụ trách vận hành)</G.Text>
                </G.Cluster>
            </State>
        </Matrix>
    ),
    play: async ({ canvasElement }) => {
        const tiles = canvasElement.querySelectorAll<HTMLElement>('[data-component="IconTile"]')
        if (tiles.length < 6) throw new Error(`Expected at least 6 IconTile instances from LogoChip, got ${String(tiles.length)}`)
        const diagramTiles = canvasElement.querySelectorAll<HTMLElement>('[data-component="IconTile"][data-grammar-in-diagram]')
        if (diagramTiles.length !== 2) throw new Error(`Expected 2 diagram-hosted IconTiles, got ${String(diagramTiles.length)}`)
        const staleTileTone = canvasElement.querySelector("[data-tile-tone]")
        if (staleTileTone !== null) throw new Error("Expected zero [data-tile-tone] attributes after A14-01 convergence")
        const dots = canvasElement.querySelectorAll('[data-slot="status-dot-mark"]')
        if (dots.length < 3) throw new Error(`Expected StatusDotMark swatches in FlowLegend, got ${String(dots.length)}`)
    },
}
