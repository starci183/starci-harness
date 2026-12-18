import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { glyphSource } from "../core/leaf/Icon/glyphs.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Leaves/Icon" }
export default meta
type Story = StoryObj

const SEARCH_GLYPH = glyphSource("search")
const BELL_GLYPH = glyphSource("bell")
const CHECK_GLYPH = glyphSource("success")
const ARROW_GLYPH = glyphSource("arrow-end")

/** Icon usages across the Grammar icon table (control, row, head, text) plus loading skeleton. */
export const States: Story = {
    render: () => (
        <Matrix>
            <State label="Usages: control (16), row (20), head (24), text (1em)" direction="row">
                <G.Icon source={SEARCH_GLYPH} usage="control" ariaLabel="Tìm kiếm" />
                <G.Icon source={BELL_GLYPH} usage="row" ariaLabel="Thông báo" />
                <G.Icon source={CHECK_GLYPH} usage="head" ariaLabel="Hoàn tất" />
                <G.Icon source={ARROW_GLYPH} usage="text" ariaLabel="Đi tiếp" />
            </State>
            <State label="Loading parity" direction="row">
                <G.Icon source={SEARCH_GLYPH} usage="control" isLoading />
                <G.Icon source={BELL_GLYPH} usage="row" isLoading />
                <G.Icon source={CHECK_GLYPH} usage="head" isLoading />
            </State>
        </Matrix>
    ),
}
