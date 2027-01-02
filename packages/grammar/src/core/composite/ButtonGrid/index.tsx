"use client"

import type { CSSProperties } from "react"
import { Button as AriaButton } from "react-aria-components"
import { Icon, type IconSource } from "../../leaf/Icon/index.js"
import { withRegionInert } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"

/** What a cell shows: its words, with a short fact and a glyph at its end, or a glyph alone that the words name. */
type ButtonGridFace =
    | {
        /** The cell is its glyph alone, a square: `label` is then its accessible name only. */
        readonly isIconOnly: true
        readonly source: IconSource
        readonly detail?: never
        readonly endSource?: never
    }
    | {
        readonly isIconOnly?: false
        readonly source?: never
        /** One short fact at the end of the cell ("3"), muted. With it or `endSource` the label stands at the start; without them it is centred. */
        readonly detail?: string
        /** A decorative glyph at the very end of the cell: where the press goes (an arrow up, an arrow down). */
        readonly endSource?: IconSource
    }

/** One cell: its words and what it shows. */
export type ButtonGridItem = ButtonGridFace & {
    readonly id: string
    /** The words of the cell, which are its accessible name too. */
    readonly label: string
    readonly isDisabled?: boolean
}

/** A cell that is a command of its own. */
export type ButtonGridCommand = ButtonGridItem & { readonly onPress: () => void }

/** A cell that is one of the values to choose from: the grid says which was pressed. */
export type ButtonGridChoice = ButtonGridItem & { readonly onPress?: never }

/** The two uses: every cell does its own thing, or one cell of them is the chosen one. */
type ButtonGridUse =
    | {
        readonly items: ReadonlyArray<ButtonGridCommand>
        readonly selectedId?: never
        readonly onSelect?: never
    }
    | {
        readonly items: ReadonlyArray<ButtonGridChoice>
        /** The cell that is chosen now; `null` when none is. */
        readonly selectedId: string | null
        /** Runs on every press, the chosen cell's too, so the app may take the choice back or go there again. */
        readonly onSelect: (id: string) => void
    }

export type ButtonGridProps = NoChildren & ButtonGridUse & {
    /** The accessible name of the group ("Zoom"), in the app's language. */
    readonly label: string
    /** The cells of one row; the rows follow from the number of items. A last row that is short is filled by its last cell. */
    readonly columns: number
}

/** The outer corners of the block a cell stands in, by its place: a cell may hold two (a single row or column) or all four (a single cell). */
const cornersOf = (index: number, count: number, columns: number): string | undefined => {
    const lastRowStart = Math.floor((count - 1) / columns) * columns
    const corners = [
        ...(index === 0 ? ["start-start"] : []),
        ...(index === columns - 1 ? ["start-end"] : []),
        ...(index === lastRowStart ? ["end-start"] : []),
        ...(index === count - 1 ? ["end-end"] : []),
    ]
    return corners.length === 0 ? undefined : corners.join(" ")
}

const Face = ({ item }: { readonly item: ButtonGridItem }) => (item.isIconOnly === true ? <Icon source={item.source} usage="control" /> : (
    <>
        <span className="starci-core-button-grid-label">{item.label}</span>
        {item.detail === undefined ? null : <span className="starci-core-button-grid-detail">{item.detail}</span>}
        {item.endSource === undefined ? null : <Icon source={item.endSource} usage="control" />}
    </>
))

const ButtonGridInner = (props: ButtonGridProps) => {
    const { label, items } = props
    const count = items.length
    if (count === 0) return null
    /* Fewer items than columns are one row of as many cells. */
    const columns = Math.min(Math.max(1, Math.floor(props.columns)), count)
    const lastSpan = columns - ((count - 1) % columns)
    return (
        <div
            className="starci-core-button-grid"
            data-tier="composite"
            data-component="ButtonGrid"
            role="group"
            aria-label={label}
            style={{ "--_grid-columns": columns, "--_grid-last-span": lastSpan } as CSSProperties}
        >
            {items.map((item, index) => (
                <AriaButton
                    key={item.id}
                    className="starci-core-button-grid-cell"
                    data-grammar-button-grid-cell={item.id}
                    data-grammar-cell-face={item.isIconOnly === true ? "icon" : item.detail === undefined && item.endSource === undefined ? "label" : "ended"}
                    data-grammar-cell-corners={cornersOf(index, count, columns)}
                    isDisabled={item.isDisabled === true}
                    onPress={() => {
                        if (props.onSelect === undefined) item.onPress?.()
                        else props.onSelect(item.id)
                    }}
                    {...(item.isIconOnly === true ? { "aria-label": item.label } : {})}
                    {...(props.onSelect === undefined ? {} : { "aria-pressed": props.selectedId === item.id })}
                >
                    <Face item={item} />
                </AriaButton>
            ))}
        </div>
    )
}

/**
 * Use when a few short commands, or the values of one choice, belong together as one block over a picture, a map or a canvas (zoom in and out, the views of a room);
 * not for one or two ordinary actions: `Button` in a `Cluster`; not for the views of a page: `Tabs`; not for a value of a form: `RadioGroup`.
 *
 * `ButtonGrid`: buttons joined into one block of `columns` cells a row. Only the block has a frame and round corners; the cells are square, touch, and are parted
 * by one line, and no cell has a border of its own. A cell is the one control height, a glyph alone a square, a column as wide as its longest words, so short
 * labels keep a row short and the columns of several rows line up. A short last row is filled by its last cell. The cell under the pointer and the chosen one take a
 * neutral ground, never the accent. The block is as wide as its cells and never wider than its place: a label with no room wraps, and its row grows.
 *
 * Two uses, kept apart by the types: commands, each item with its own `onPress`; or one chosen of them, `selectedId` (`null`: none yet) and `onSelect`,
 * where each cell says by `aria-pressed` whether it is the chosen one.
 */
export const ButtonGrid = withRegionInert(ButtonGridInner)
