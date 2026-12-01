"use client"

import { HiddenSkeleton, withRegionInert } from "../../regionScope.js"
import { Button as HeroButton, Spinner as HeroSpinner, buttonVariants } from "@heroui/react"
import { Icon } from "../Icon/index.js"
import { glyphSource } from "../Icon/glyphs.js"
import type { NoChildren } from "../../tier.js"

export type AddChipSize = "sm" | "md"

export type AddChipProps = NoChildren & {
    /** What the press adds, said as the command in the app's language ("Thêm cách bắt đầu", "Thêm trigger tự động"); the plus glyph is drawn before it. */
    readonly label: string
    readonly onPress?: () => void
    /** `sm` (default, 32) beside a `TagGroup size="sm"` or inside a card or a node; `md` (40) beside `md` controls. */
    readonly size?: AddChipSize
    readonly isDisabled?: boolean
    /** The add is running (a dialog's data loads): the plus becomes a spinner and the chip keeps its box. */
    readonly isPending?: boolean
    readonly isLoading?: boolean
}

/**
 * The dashed "add" chip (0.64.28, NIVO's "+ Thêm cách bắt đầu" on a door card and "+ Thêm trigger tự động" on a graph's start): the place where one more
 * item of a set will stand, drawn as an empty pill with a DASHED border in the border colour, the plus glyph (16) and the command in the muted ink,
 * no fill. It stands at the end of the chips (or the items) it adds to, the same height as a control of its size; a hover fills it with the row
 * hover ground and inks it in the foreground. It is a command (a `<button>`), never a tag the user entered, never a status.
 *
 * Contract: A11Y-2 (the label is the accessible name; the glyph is silent).
 */
const AddChipInner = (props: AddChipProps) => (props.isLoading === true ? <HiddenSkeleton><AddChipFace {...props} /></HiddenSkeleton> : <AddChipFace {...props} />)

const AddChipFace = ({ label, onPress, size = "sm", isDisabled = false, isPending = false, isLoading = false }: AddChipProps) => (
    <HeroButton
        data-tier="leaf"
        data-component="AddChip"
        data-contract="A11Y-2"
        data-size={size}
        data-loading={isLoading ? "true" : "false"}
        data-action-pending={isPending ? "true" : "false"}
        aria-busy={isPending || undefined}
        isDisabled={isDisabled || isPending || isLoading}
        className={buttonVariants({ variant: "outline", size, className: "starci-core-add-chip" })}
        {...(onPress === undefined ? {} : { onPress })}
    >
        {isPending ? <HeroSpinner size="sm" color="current" aria-hidden="true" /> : <Icon source={glyphSource("plus")} usage="control" />}
        <span data-grammar-add-chip-label="true">{label}</span>
    </HeroButton>
)

export const AddChip = withRegionInert(AddChipInner)
