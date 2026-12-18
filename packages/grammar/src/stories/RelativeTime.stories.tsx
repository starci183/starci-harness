import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Catalog/RelativeTime" }
export default meta
type Story = StoryObj

/** Relative long, compact and digital countdown modes of RelativeTime. */
export const States: Story = {
    render: () => (
        <Matrix maxWidth={560}>
            <State label="Relative (long & compact)" direction="column">
                <G.RelativeTime
                    dateTime="2026-12-18T06:00:00Z"
                    locale="vi"
                    fallback="2026-12-18T06:00:00Z"
                />
                <G.RelativeTime
                    dateTime="2026-12-18T06:00:00Z"
                    locale="en"
                    style="compact"
                    tone="muted"
                    fallback="15 min"
                />
            </State>
            <State label="Countdown (expired fallback)" direction="column">
                <G.RelativeTime
                    dateTime="2020-01-01T00:00:00Z"
                    locale="en"
                    mode="countdown"
                    format="digital"
                    expiredLabel="Window closed"
                    fallback="0:00"
                />
            </State>
        </Matrix>
    ),
}
