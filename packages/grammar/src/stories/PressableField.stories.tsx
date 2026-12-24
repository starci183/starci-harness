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

export const ControlsDirectLoading: Story = {
  render: () => (
    <Matrix maxWidth={680}>
      <State label="PressableField — ready vs loading" direction="column">
        <G.Stack gap="row">
          <G.PressableField label="Chi nhánh phụ trách" placeholder="Chi nhánh Quận 3" onPress={() => undefined} />
          <G.PressableField label="Chi nhánh phụ trách" placeholder="Chi nhánh Quận 3" onPress={() => undefined} isLoading />
        </G.Stack>
      </State>
      <State label="Rating — ready vs loading" direction="column">
        <G.Stack gap="row">
          <G.Rating label="Mức độ hài lòng của khách" defaultValue={4} valueLabel={(v, m) => `${String(v)} trên ${String(m)} sao`} />
          <G.Rating label="Mức độ hài lòng của khách" defaultValue={4} valueLabel={(v, m) => `${String(v)} trên ${String(m)} sao`} isLoading />
        </G.Stack>
      </State>
      <State label="Slider — ready vs loading" direction="column">
        <G.Stack gap="row">
          <G.Slider label="Ngân sách quảng cáo mỗi ngày (nghìn đồng)" defaultValue={350} minValue={100} maxValue={1000} step={50} />
          <G.Slider label="Ngân sách quảng cáo mỗi ngày (nghìn đồng)" defaultValue={350} minValue={100} maxValue={1000} step={50} isLoading />
        </G.Stack>
      </State>
    </Matrix>
  ),
};

ControlsDirectLoading.parameters = { ...{ layout: 'padded' }, ...ControlsDirectLoading.parameters };
