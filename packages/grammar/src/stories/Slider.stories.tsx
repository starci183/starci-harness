import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State, noop } from "./fixtures.js"

const meta: Meta = { title: "Catalog/Slider" }
export default meta
type Story = StoryObj

/** Single value, range, disabled and loading states of Slider. */
export const States: Story = {
    render: () => (
        <Matrix maxWidth={560}>
            <State label="Single threshold" direction="column">
                <G.Slider
                    label="Ngưỡng tự động nhắc lịch (giờ)"
                    defaultValue={24}
                    minValue={1}
                    maxValue={72}
                    step={1}
                    onValueChange={noop}
                />
            </State>
            <State label="Price range" direction="column">
                <G.Slider
                    label="Daily budget range"
                    defaultValue={[200, 800]}
                    minValue={0}
                    maxValue={1000}
                    step={50}
                    thumbLabels={["Minimum budget", "Maximum budget"]}
                    onValueChange={noop}
                />
            </State>
            <State label="Loading" direction="column">
                <G.Slider label="Ngưỡng tự động nhắc lịch (giờ)" isLoading />
            </State>
        </Matrix>
    ),
}
