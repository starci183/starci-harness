"use client"

import { Icon } from "./leaf/Icon/index.js"
import { glyphSource } from "./leaf/Icon/glyphs.js"
import { PlainPressable } from "./PlainPressable.js"

export type RowExpanderProps = {
    /** Whether the row's detail is open now. */
    readonly isExpanded: boolean
    /** The accessible name ("Xem chi tiết đơn 1042"): the caret has no words of its own. */
    readonly label: string
    /** Runs on a press with the state the row asks for. */
    readonly onExpandedChange: (next: boolean) => void
    readonly isDisabled?: boolean
}

/**
 * The caret of an expandable table row (owner 2026-12-02; HeroUI's accordion): put it in the LAST cell of the row, so it stands at the row's END, the
 * same caret as the Accordion's. ONE chevron that points down when the detail is closed and turns up (180 degrees, with the short motion, never swapped
 * for another glyph) when it is open. It is a real button (`aria-expanded`, named by `label`); its press never presses the row. The detail itself is
 * the app's: it draws it under the row's words, or in a row of its own, from its own `isExpanded` state (`DataTable` has no expansion state). Its press
 * target is the one control size, 40 (0.64.49, DNA-COMMON-ONE-CONTROL-SIZE), the caret 1em inside it.
 */
export const RowExpander = ({ isExpanded, label, onExpandedChange, isDisabled }: RowExpanderProps) => (
    <PlainPressable size="control" aria-label={label} aria-expanded={isExpanded} onPress={() => onExpandedChange(!isExpanded)} {...(isDisabled === undefined ? {} : { isDisabled })}>
        <span className="starci-core-row-expander" data-component="RowExpander" data-contract="A11Y-2 MOTION-2" data-expanded={isExpanded ? "true" : undefined} aria-hidden="true">
            <Icon source={glyphSource("chevron-down")} usage="text" />
        </span>
    </PlainPressable>
)
