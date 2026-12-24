"use client"

import type { ReactNode } from "react"
import { GroundScope } from "../../groundContext.js"
import { Button } from "../../leaf/Button/index.js"
import { Text } from "../../leaf/Text/index.js"
import type { NoChildren } from "../../tier.js"
import { useStanding } from "../../standingContext.js"

/** The most keys one keyboard row holds; a longer row is split into rows of this many, in order, so no key is lost. */
export const CARD_KEYBOARD_ROW_MAX = 3

/**
 * One key of a card keyboard: its label and what pressing it does, a destination (`href`) or a command (`onPress`).
 * `kind` states the key's weight: `primary` the card's one main answer (filled), `danger` an answer that loses something (danger ink), `plain`
 * (default) any other answer or a link (neutral ink). `meta` is the key's one short fact at its end edge ("120.000 ₫", "3 chỗ"), drawn in a `list`
 * keyboard. `opens` ends the label in Grammar's arrow: the key leads to a page instead of answering.
 */
export type CardKey = {
    readonly id: string
    readonly label: string
    readonly kind?: "primary" | "danger" | "plain"
    readonly meta?: string
    readonly opens?: boolean
    readonly onPress?: () => void
    readonly href?: string
    readonly isPending?: boolean
    readonly isDisabled?: boolean
}

/** Rows of 1 to 3 keys (the inline keyboard), named for assistive technology by `label` ("Duyệt bài đăng"). */
export type CardKeyboardRows = {
    readonly kind: "rows"
    readonly label: string
    readonly rows: ReadonlyArray<ReadonlyArray<CardKey>>
}

/** A pick list: one key per row, its label at the start and its `meta` at the end (a service and its price). */
export type CardKeyboardList = {
    readonly kind: "list"
    readonly label: string
    readonly keys: ReadonlyArray<CardKey>
}

/**
 * The input a card ends in: the app's field (a Grammar `Input`, `NumberField` or `DateField` with `isLabelHidden`; its placeholder says what it asks)
 * and the send key beside it, drawn as the primary.
 */
export type CardKeyboardInput = {
    readonly kind: "input"
    readonly field: ReactNode
    readonly send: Omit<CardKey, "kind" | "meta" | "opens">
}

/** The card was answered: the keyboard folds to this one muted line ("Đã duyệt bởi An · 10:32"). */
export type CardKeyboardSettled = {
    readonly kind: "settled"
    readonly line: string
}

/** What the bottom area of a card holds, as data: a keyboard, a pick list, an input row, or the settled line. */
export type CardKeyboardData = CardKeyboardRows | CardKeyboardList | CardKeyboardInput | CardKeyboardSettled

/** Where the keyboard stands: `inside` (default) the card face, at its foot; `attached` under the face as the reply keyboard, sharing its edge. */
export type CardKeyboardProps = NoChildren & CardKeyboardData & { readonly placement?: "inside" | "attached" }

const VARIANT = { primary: "primary", danger: "danger", plain: "border" } as const

/** Rows as drawn: empty rows dropped, a row longer than three split into rows of three. */
export const keyboardRowsOf = (rows: ReadonlyArray<ReadonlyArray<CardKey>>): ReadonlyArray<ReadonlyArray<CardKey>> =>
    rows.flatMap((row) => {
        const keys = row.filter((key) => key.label.trim() !== "")
        const out: Array<ReadonlyArray<CardKey>> = []
        for (let at = 0; at < keys.length; at += CARD_KEYBOARD_ROW_MAX) out.push(keys.slice(at, at + CARD_KEYBOARD_ROW_MAX))
        return out
    })

/** True when the data draws nothing (no key with words, an empty settled line): the card then has no bottom area. */
export const isEmptyKeyboard = (data: CardKeyboardData): boolean =>
    data.kind === "rows" ? keyboardRowsOf(data.rows).length === 0 : data.kind === "list" ? data.keys.every((key) => key.label.trim() === "") : data.kind === "settled" ? data.line.trim() === "" : false

const Key = ({ cardKey, kind, layout }: { readonly cardKey: CardKey; readonly kind: "primary" | "danger" | "plain"; readonly layout: "rows" | "list" }) => {
    const shared = {
        variant: VARIANT[kind],
        size: "md" as const,
        width: "fill" as const,
        isPending: cardKey.isPending === true,
        isDisabled: cardKey.isDisabled === true,
        ...(cardKey.meta === undefined ? {} : { endContent: <span className="starci-core-card-keyboard-meta">{cardKey.meta}</span> }),
        ...(cardKey.opens === true && cardKey.meta === undefined ? { endArrow: true as const } : {}),
    }
    return (
        <span className="starci-core-card-keyboard-key" data-grammar-key-kind={kind}>
            <GroundScope value={{ kind: "key", keyKind: kind, layout }}>
                {cardKey.href === undefined
                    ? <Button {...shared} {...(cardKey.onPress === undefined ? {} : { onPress: cardKey.onPress })}>{cardKey.label}</Button>
                    : <Button {...shared} href={cardKey.href}>{cardKey.label}</Button>}
            </GroundScope>
        </span>
    )
}

/**
 * COMPOSITE - `CardKeyboard`: the bottom area of a message card (Telegram's inline keyboard), drawn by the card face from `keyboard` data, never placed
 * by an app. `rows`: rows of 1 to 3 keys, each its equal share of the row, the rows running edge to edge of the card under a seam, a seam between rows and
 * between the keys of a row, every key at least the touch size (44) tall; the primary key is filled, a danger key in the danger ink, a plain key in the
 * foreground. `list`: one key per row, the label at the start and its `meta` at the end. `input`: the app's field and the primary send key on one row at
 * the card's inset. `settled`: the answered card, one muted line in the keyboard's place. `placement="attached"`: the reply keyboard under the card face,
 * the face's bottom corners squared and the keyboard's rounded, one shared edge.
 * Contract: BOUNDARY-3 (the seams), A11Y-2 (the group is named by `label`), TARGET-1 (the 44 key).
 */
export const CardKeyboard = (props: CardKeyboardProps) => {
    const placement = props.placement ?? "inside"
    const { bubble } = useStanding()
    const base = { className: "starci-core-card-keyboard", "data-component": "CardKeyboard", "data-tier": "composite", "data-grammar-keyboard-kind": props.kind, "data-grammar-keyboard-placement": placement, "data-contract": "BOUNDARY-3 A11Y-2", ...(bubble === undefined ? {} : { "data-grammar-in-bubble": "true", "data-grammar-bubble-card": bubble.isCard ? "true" : "false" }) } as const
    if (props.kind === "settled") {
        return props.line.trim() === "" ? null : (
            <div {...base}>
                <Text role="caption">{props.line}</Text>
            </div>
        )
    }
    if (props.kind === "input") {
        return (
            <div {...base}>
                <span className="starci-core-card-keyboard-field">{props.field}</span>
                <span className="starci-core-card-keyboard-send">
                    {props.send.href === undefined
                        ? <Button variant="primary" size="md" isPending={props.send.isPending === true} isDisabled={props.send.isDisabled === true} {...(props.send.onPress === undefined ? {} : { onPress: props.send.onPress })}>{props.send.label}</Button>
                        : <Button variant="primary" size="md" isPending={props.send.isPending === true} isDisabled={props.send.isDisabled === true} href={props.send.href}>{props.send.label}</Button>}
                </span>
            </div>
        )
    }
    const rows = props.kind === "rows" ? keyboardRowsOf(props.rows) : props.keys.filter((key) => key.label.trim() !== "").map((key) => [key])
    if (rows.length === 0) return null
    return (
        <div {...base} role="group" aria-label={props.label}>
            {rows.map((row) => (
                <div key={row.map((key) => key.id).join(" ")} className="starci-core-card-keyboard-row" data-grammar-keys={row.length}>
                    {row.map((key) => <Key key={key.id} cardKey={key} kind={key.kind ?? "plain"} layout={props.kind} />)}
                </div>
            ))}
        </div>
    )
}
