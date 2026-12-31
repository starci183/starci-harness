"use client"

import { useRef, useState } from "react"
import { withRegionLoading } from "../../../core/regionScope.js"
import type { NoChildren } from "../../../core/tier.js"

/** One block the reader can place: its id and what it says (a piece of code, a word). */
export type Token = {
    readonly id: string
    readonly label: string
}

/** The words of the bank, in the app's language. English defaults. */
export type TokenBankLabels = {
    /** Accessible name of the line the blocks are placed on. */
    readonly answer: string
    /** Accessible name of the blocks still to place. */
    readonly bank: string
    /** Said on the empty line. */
    readonly empty: string
    /** Accessible name of a placed block: pressing it takes it out. */
    readonly remove: (label: string) => string
    /** Announced after a block is placed, with its position from 1. */
    readonly added: (label: string, position: number) => string
    /** Announced after a block is taken out. */
    readonly removed: (label: string) => string
    /** The grade, drawn under the line. */
    readonly right: string
    readonly wrong: string
}

export type TokenBankProps = NoChildren & {
    /** What the reader is asked to order ("Put the lines in order"). Names the whole group. */
    readonly label: string
    /** Every block, in the order the bank shows them. A word that is needed twice is two blocks with two ids. */
    readonly tokens: ReadonlyArray<Token>
    /** The placed block ids, in the reader's order. */
    readonly value: ReadonlyArray<string>
    readonly onValueChange: (value: Array<string>) => void
    /** The answer is graded: the blocks stay where they are and the grade is drawn and said. */
    readonly result?: "right" | "wrong"
    readonly isDisabled?: boolean
    readonly isLoading?: boolean
    readonly labels?: Partial<TokenBankLabels>
}

const LABELS: TokenBankLabels = {
    answer: "Your answer",
    bank: "Blocks",
    empty: "Tap the blocks in order",
    remove: (label) => `Remove ${label}`,
    added: (label, position) => `${label} placed at ${position}`,
    removed: (label) => `${label} removed`,
    right: "Correct",
    wrong: "Not quite",
}

/**
 * COMPOSITE - `TokenBank` (Offset Pop): put blocks in order instead of typing on a phone. A press on a block in the bank places it at the end of the
 * line and leaves a socket behind, so nothing moves under the thumb; a press on a placed block takes it back. Every block is a button and each move is
 * announced. The line wraps and keeps no line breaks and no indents.
 * Use when the answer is an order of known pieces (lines of code, words of a sentence), graded from a `CheckBar`; not when indentation is part of it.
 */
const TokenBankInner = ({ label, tokens, value, onValueChange, result, isDisabled = false, isLoading = false, labels }: TokenBankProps) => {
    const words = { ...LABELS, ...labels }
    const [announcement, setAnnouncement] = useState("")
    const bank = useRef<Map<string, HTMLButtonElement>>(new Map())
    const isLocked = isDisabled || isLoading || result !== undefined
    const byId = new Map(tokens.map((token) => [token.id, token]))
    const placed = value.map((id) => byId.get(id)).filter((token): token is Token => token !== undefined)

    const place = (token: Token) => {
        if (isLocked || value.includes(token.id)) return
        onValueChange([...value, token.id])
        setAnnouncement(words.added(token.label, value.length + 1))
    }
    const take = (token: Token) => {
        if (isLocked) return
        onValueChange(value.filter((id) => id !== token.id))
        setAnnouncement(words.removed(token.label))
        // The pressed block leaves the line; focus goes back to where it stands in the bank.
        bank.current.get(token.id)?.focus()
    }

    return (
        <div
            data-tier="composite"
            data-component="TokenBank"
            data-loading={isLoading ? "true" : "false"}
            {...(result === undefined ? {} : { "data-grammar-result": result })}
            className="starci-offset-token-bank"
            role="group"
            aria-label={label}
            aria-busy={isLoading || undefined}
            inert={isLoading}
        >
            <ol className="starci-offset-token-line" aria-label={words.answer}>
                {placed.length === 0 ? <li className="starci-offset-token-empty">{isLoading ? "" : words.empty}</li> : null}
                {placed.map((token) => (
                    <li key={token.id}>
                        <button type="button" className="starci-offset-token" aria-label={words.remove(token.label)} aria-disabled={isLocked || undefined} onClick={() => take(token)}>
                            {token.label}
                        </button>
                    </li>
                ))}
            </ol>
            {result === undefined ? null : <p className="starci-offset-token-grade">{result === "right" ? words.right : words.wrong}</p>}
            <div className="starci-offset-token-blocks" role="group" aria-label={words.bank}>
                {tokens.map((token) => {
                    const isUsed = value.includes(token.id)
                    return (
                        <button
                            key={token.id}
                            ref={(node) => {
                                if (node === null) bank.current.delete(token.id)
                                else bank.current.set(token.id, node)
                            }}
                            type="button"
                            className="starci-offset-token"
                            {...(isUsed ? { "data-used": "true" } : {})}
                            aria-disabled={isUsed || isLocked || undefined}
                            onClick={() => place(token)}
                        >
                            {token.label}
                        </button>
                    )
                })}
            </div>
            <span role="status" className="starci-core-nav-visually-hidden">{announcement}</span>
        </div>
    )
}

export const TokenBank = withRegionLoading(TokenBankInner)
