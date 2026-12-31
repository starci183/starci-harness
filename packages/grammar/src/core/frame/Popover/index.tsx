import { PopoverPart, type PopoverPlacement, type PopoverProps, type PopoverSize } from "../../PopoverPart.js"

export type { PopoverPlacement, PopoverProps, PopoverSize }

/**
 * Use when a press only opens something to glance at or a few fields; not for what most visits need, or a list of commands: `DropdownMenu`.
 *
 * FRAME - `Popover`: rich, interactive content anchored to a trigger; see `PopoverPart` for the mechanics.
 */
export const Popover = (props: PopoverProps) => <PopoverPart {...props} stamp="frame" />
