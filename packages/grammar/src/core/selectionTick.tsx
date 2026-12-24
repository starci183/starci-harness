import type { ReactElement } from "react"
import { HeroCheck, HeroMinus } from "./leaf/Icon/heroicons.js"

/** What a vendor choice says of itself to its indicator. */
type TickState = { readonly isSelected?: boolean; readonly isIndeterminate?: boolean }

/** The mark of a choice, for the indicator slot of a checkbox, a menu entry or a list option: the check once chosen, the bar when only part is, nothing before. */
export const selectionTick = ({ isSelected = false, isIndeterminate = false }: TickState): ReactElement | null =>
    isIndeterminate ? <HeroMinus className="starci-core-tick" aria-hidden="true" /> : isSelected ? <HeroCheck className="starci-core-tick" aria-hidden="true" /> : null
