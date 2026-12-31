"use client"

import { Button as HeroButton } from "@heroui/react"
import { withRegionLoading } from "../../../core/regionScope.js"
import { RadioGroup } from "../../../core/composite/RadioGroup/index.js"
import { Drawer } from "../../../core/frame/Drawer/index.js"
import { Button } from "../../../core/leaf/Button/index.js"
import { Icon } from "../../../core/leaf/Icon/index.js"
import { glyphSource } from "../../../core/leaf/Icon/glyphs.js"
import type { NoChildren } from "../../../core/tier.js"

/** One choice of a `PickRow`. */
export type PickRowOption = {
    readonly id: string
    readonly label: string
    readonly description?: string
    readonly isDisabled?: boolean
    /** Why a disabled choice cannot be taken (a time already booked stays in the list with it); shown under it in place of the description. */
    readonly reason?: string
}

/** The words of the sheet, in the app's language. English defaults. */
export type PickRowLabels = {
    /** Heading of the sheet (a question). Default: the row's `label`. */
    readonly question?: string
    /** What the row shows while nothing is chosen. */
    readonly empty: string
    /** The button that closes the sheet. */
    readonly done: string
    /** Accessible name of the sheet's close button. */
    readonly close: string
}

export type PickRowProps = NoChildren & {
    /** What is chosen ("Language"). */
    readonly label: string
    readonly options: ReadonlyArray<PickRowOption>
    readonly value: string | null
    readonly onValueChange: (value: string) => void
    readonly isDisabled?: boolean
    /** The value is still unknown: the same row, dashed and inert. */
    readonly isLoading?: boolean
    readonly labels?: Partial<PickRowLabels>
}

const LABELS: PickRowLabels = { empty: "Not chosen", done: "Done", close: "Close" }

/**
 * COMPOSITE - `PickRow` (Offset Pop, in place of `Select`): one key that shows what is chosen; pressing it opens every choice as a key in a bottom
 * sheet. A choice takes effect at once; the sheet stays until the reader closes it, so the arrow keys can move through the choices.
 * Use when the choices are five or more (four among other settings, or names that are nearly sentences), or are time slots; not when they fit in sight
 * or are a screen's only question: `RadioGroup`; not when they need a search: `SearchField` over a `Section kind="list"` on a screen of its own.
 */
const PickRowInner = ({ label, options, value, onValueChange, isDisabled = false, isLoading = false, labels }: PickRowProps) => {
    const words = { ...LABELS, ...labels }
    const chosen = options.find((option) => option.id === value)
    const row = (
        <HeroButton
            data-tier="composite"
            data-component="PickRow"
            data-loading={isLoading ? "true" : "false"}
            className="starci-offset-pick-row"
            variant="tertiary"
            fullWidth
            isDisabled={isDisabled || isLoading}
        >
            <span className="starci-offset-pick-row-label">{label}</span>
            <span className="starci-offset-pick-row-value">{isLoading ? "" : (chosen?.label ?? words.empty)}</span>
            <Icon source={glyphSource("chevron-end")} usage="control" />
        </HeroButton>
    )
    if (isLoading) return row
    return (
        <Drawer
            title={words.question ?? label}
            placement="bottom"
            closeLabel={words.close}
            trigger={row}
            footer={(close) => <Button variant="primary" width="fill" onPress={close}>{words.done}</Button>}
        >
            <RadioGroup
                label={label}
                isLabelHidden
                appearance="rows"
                value={value}
                onValueChange={onValueChange}
                options={options.map((option) => {
                    const description = option.isDisabled === true && option.reason !== undefined ? option.reason : option.description
                    return {
                        value: option.id,
                        label: option.label,
                        ...(description === undefined ? {} : { description }),
                        ...(option.isDisabled === true ? { isDisabled: true } : {}),
                    }
                })}
            />
        </Drawer>
    )
}

export const PickRow = withRegionLoading(PickRowInner)
