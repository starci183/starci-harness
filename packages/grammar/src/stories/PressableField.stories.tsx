import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { glyphSource } from "../core/leaf/Icon/glyphs.js"
import { Matrix, State, noop } from "./fixtures.js"

const meta: Meta = { title: "Catalog/PressableField" }
export default meta
type Story = StoryObj

/** Ready, shortcut, disabled and loading states of PressableField. */
export const States: Story = {
    render: () => (
        <Matrix maxWidth={560}>
            <State label="Search trigger with shortcut" direction="column">
                <G.PressableField
                    label="Quick search"
                    placeholder="Tìm khách hàng, đơn hàng hoặc ghi chú..."
                    source={glyphSource("search")}
                    shortcut="Ctrl K"
                    onPress={noop}
                />
            </State>
            <State label="Disabled" direction="column">
                <G.PressableField
                    label="Workspace command palette"
                    placeholder="Search commands..."
                    isDisabled
                    onPress={noop}
                />
            </State>
            <State label="Loading" direction="column">
                <G.PressableField
                    label="Quick search"
                    placeholder="Tìm khách hàng..."
                    isLoading
                />
            </State>
        </Matrix>
    ),
}
