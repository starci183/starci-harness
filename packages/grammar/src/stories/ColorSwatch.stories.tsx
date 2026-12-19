import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Leaves/Color swatch" }
export default meta
type Story = StoryObj

/** ColorSwatch states: brand palette samples, light/dark swatches, and loading skeleton. */
export const States: Story = {
    render: () => (
        <Matrix>
            <State label="Brand samples" direction="row">
                <G.ColorSwatch color="#D13B3B" label="NIVO Brand Red" />
                <G.ColorSwatch color="#7547FF" label="Core Violet" />
                <G.ColorSwatch color="#0F766E" label="Teal" />
                <G.ColorSwatch color="#FFFFFF" label="Paper White" />
                <G.ColorSwatch color="#1C1524" label="Ink Black" />
            </State>
            <State label="Loading" direction="row">
                <G.ColorSwatch color="#D13B3B" label="Loading brand color" isLoading />
            </State>
        </Matrix>
    ),
}
