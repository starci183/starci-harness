"use client"

import { FieldSkeletonScope } from "../Field/index.js"
import { withRegionLoading } from "../../regionScope.js"
import { Icon, type IconSource } from "../Icon/index.js"
import {
    pressableFieldClassName,
    pressableFieldContentClassName,
    pressableFieldPlaceholderClassName,
    pressableFieldShortcutClassName,
} from "./classNames.js"
import type { NoChildren } from "../../tier.js"

export type PressableFieldProps = NoChildren & {
    /** In a `Grid kind="form"` (`FormGrid`): `full` makes the field stand alone on its own row across every column. The control itself ignores it. */
    readonly span?: "full"
    /** Unresolved: the label, the control and the description are inert Skeleton shapes; a loading region is inherited. */
    readonly isLoading?: boolean
    /** Accessible name of the control; the placeholder is decoration, not a name. */
    readonly label: string
    /** Placeholder-style copy that says what pressing the field will let the reader do. */
    readonly placeholder: string
    readonly source?: IconSource
    /** Keyboard hint shown at the end of the field, rendered as a `kbd`. */
    readonly shortcut?: string
    readonly isDisabled?: boolean
    readonly onPress?: () => void
}

/**
 * A field you press instead of type into.
 *
 * It is input ANATOMY, not a button variant: the height, inset, corner, border and paint come from
 * the same `--field-*` contract `Input` reads, so a search trigger sitting beside real fields
 * matches them without any application restating field geometry. It never accepts text - the whole
 * field is one press target - so it carries its own accessible name and no form value.
 */
const PressableFieldControl = ({ label, placeholder, source, shortcut, isDisabled = false, onPress }: Omit<PressableFieldProps, "isLoading">) => {
    return (
        <button
            type="button"
            aria-label={label}
            disabled={isDisabled}
            data-tier="leaf"
            data-component="PressableField"
            data-disabled={isDisabled ? "true" : "false"}
            className={pressableFieldClassName}
            onClick={() => onPress?.()}
        >
            <span className={pressableFieldContentClassName}>
                {source === undefined ? null : <Icon source={source} usage="control" />}
                <span className={pressableFieldPlaceholderClassName}>{placeholder}</span>
            </span>
            {shortcut === undefined ? null : <kbd className={pressableFieldShortcutClassName}>{shortcut}</kbd>}
        </button>
    )
}

/**
 * A field you press instead of type into.
 *
 * It is input ANATOMY, not a button variant: the height, inset, corner, border and paint come from
 * the same `--field-*` contract `Input` reads, so a search trigger sitting beside real fields
 * matches them without any application restating field geometry. It never accepts text - the whole
 * field is one press target - so it carries its own accessible name and no form value.
 */
const PressableFieldRegion = ({ isLoading = false, ...props }: PressableFieldProps) => isLoading
    ? <FieldSkeletonScope component="PressableField" field={{}} control={{ kind: "field" }} />
    : <PressableFieldControl {...props} />

/** Use when something shaped like a field opens a search or a picker on press; not when the reader types in it: `SearchField` or `Input`. */
export const PressableField = withRegionLoading(PressableFieldRegion)
