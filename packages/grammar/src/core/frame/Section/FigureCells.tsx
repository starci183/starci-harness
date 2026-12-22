"use client"

import { Link as HeroLink } from "@heroui/react"
import type { CSSProperties } from "react"
import type { Figure } from "../../surfaceCardData.js"
import { Icon } from "../../leaf/Icon/index.js"
import { Badge } from "../../leaf/Badge/index.js"
import { HeroArrowDown, HeroArrowUp, HeroMinus } from "../../leaf/Icon/heroicons.js"
import { IconButton } from "../../leaf/IconButton/index.js"
import { IconTile } from "../../leaf/IconTile/index.js"
import { SkeletonPlaceholder } from "../../leaf/Skeleton/index.js"

const TREND_WORDS = { up: "Up", down: "Down", flat: "No change" } as const
/** The trend's glyph: the Heroicons outline arrow up or down, or the minus of no change (never a typed triangle or dash). */
const TREND_MARKS = { up: HeroArrowUp, down: HeroArrowDown, flat: HeroMinus } as const

/** Whether the change is good (success), bad (danger) or neutral, from its direction and which way is good. */
const trendTone = (item: Figure): "success" | "danger" | "neutral" => {
    if (item.trend === undefined || item.trend === "flat") return "neutral"
    const good = (item.trendSense ?? "higher-is-better") === "higher-is-better" ? "up" : "down"
    return item.trend === good ? "success" : "danger"
}

const PLACEHOLDER_FIGURES: readonly Figure[] = [1, 2, 3].map((n) => ({ id: `loading-${n}`, term: " ", value: "0000" }))

/** A figures owner with no known items uses the same three-cell loading shape. Bands keep their supplied shape. */
export const figureItems = (items: readonly Figure[], isLoading: boolean): readonly Figure[] =>
    isLoading && items.length === 0 ? PLACEHOLDER_FIGURES : items

/** The room of the narrowest of three cells on a phone, in px, and the width of a character of a value (24), of a label or a chip (12). */
const THIRD_ROOM = 87
const VALUE_CHAR = 14
/** A character of a value that is not a digit (a space, a letter of the count's word) is narrower. */
const VALUE_WORD_CHAR = 11
const LABEL_CHAR = 6.5
/** The room round a delta chip's words, and an `IconTile` or a command with its gap. */
const CHIP_ROOM = 24
const MARK_ROOM = 40

const longestWord = (words: string): number => Math.max(...words.split(/\s+/u).map((word) => word.length))

/** Whether a figure's words stand whole in a third of a phone: its value on one line, its label on up to three with no word broken. */
const fitsThird = (item: Figure): boolean => {
    const value = [...String(item.value)].reduce((width, char) => width + (/\d/u.test(char) ? VALUE_CHAR : VALUE_WORD_CHAR), 0) + (item.unit === undefined ? 0 : (String(item.unit).length + 1) * LABEL_CHAR) + (item.action === undefined ? 0 : MARK_ROOM)
    const chips = [item.delta?.text, item.flag?.text].map((text) => (text === undefined ? 0 : text.length * LABEL_CHAR + CHIP_ROOM))
    const label = Math.max(longestWord(item.term), item.term.length / 3 + 1) * LABEL_CHAR + (item.icon === undefined ? 0 : MARK_ROOM)
    return Math.max(value, label, longestWord(item.meta ?? "") * LABEL_CHAR, ...chips) <= THIRD_ROOM
}

/**
 * The strip a `Section kind="figures"` holds, FLAT wherever it stands (the page, a pane, a drawer; owner 2026-12-11, "A đi"): two to five key
 * figures, each a muted label over a large foreground value, with no tile, no ground, no outer border and no shadow: only a thin hairline parts two
 * figures. It answers its own width, not the viewport's: one row from 40rem, 2 x 2 from 18rem, one column below. Three figures are one row or one
 * column, never 2 + 1: a row from 30rem, and on a phone when their words fit (`fitsThird`). A figure's `delta` is a soft chip right after the value (0.64.71).
 * A real `<dl>`: the term, then the figure and its unit, then its meta as a second `<dd>` of the same term.
 * A figure's `flag` is a soft chip on its foot line, under the value (0.64.72); its `action` is a round 32 `IconButton` at the end of the value line (0.64.28).
 */
export const FigureCells = ({ items, isLoading, isDisabled = false }: { readonly items: readonly Figure[]; readonly isLoading: boolean; readonly isDisabled?: boolean }) => {
    const pending = (value: string | number) => <SkeletonPlaceholder>{value}</SkeletonPlaceholder>
    return (
        <div className="starci-core-figure-strip">
        <dl
            className="starci-core-description-list"
            data-contract="HIERARCHY-3 TRUTH-1"
            data-grammar-description-layout="stat-strip"
            data-grammar-figure-count={items.length}
            data-grammar-figure-fit={items.length === 3 && items.every(fitsThird) ? "row" : undefined}
            style={{ "--starci-core-figure-count": items.length } as CSSProperties}
            {...(isLoading ? { "aria-busy": true, "data-loading": "true" } : {})}
        >
            {items.map((item) => {
                const follows = item.href !== undefined && !isLoading && !isDisabled && item.isDisabled !== true
                return (
                <div key={item.id} className="starci-core-description-pair" style={{ "--starci-core-figure-chars": String(item.value).length } as CSSProperties} data-grammar-description-pair="true" data-grammar-figure-destination={item.href === undefined ? undefined : "true"}>
                    <dt className="starci-core-description-term starci-core-description-stat-term">
                        {item.icon === undefined ? null : <IconTile source={item.icon} tone="neutral" />}
                        <span>{item.term}</span>
                    </dt>
                    <dd
                        className="starci-core-description-value starci-core-description-figure"
                        data-contract="FONT-5"
                        {...(item.action === undefined ? {} : { "data-grammar-figure-action": "true" })}
                    >
                        <span className="starci-core-description-figure-value">{isLoading ? pending(item.value) : item.value}</span>
                        {item.unit === undefined ? null : <span className="starci-core-description-unit">{item.unit}</span>}
                        {item.delta === undefined || isLoading ? null : (
                            <span className="starci-core-description-figure-delta" data-grammar-figure-delta={item.delta.tone}>
                                <Badge tone={item.delta.tone}>{item.delta.text}</Badge>
                            </span>
                        )}
                        {!follows || item.href === undefined ? null : (
                            <HeroLink
                                aria-label={`${item.term}: ${String(item.value)}${item.unit === undefined ? "" : ` ${String(item.unit)}`}`}
                                className="starci-core-figure-link"
                                data-grammar-figure-link="true"
                                href={item.href}
                                {...(item.onFollow === undefined ? {} : { onPress: () => item.onFollow?.() })}
                            />
                        )}
                        {item.action === undefined ? null : (
                            <span className="starci-core-description-figure-action">
                                <IconButton
                                    label={item.action.label}
                                    source={item.action.source}
                                    onPress={item.action.onPress}
                                    isLoading={isLoading}
                                    {...(item.action.isPending === undefined ? {} : { isPending: item.action.isPending })}
                                    {...(isDisabled || item.action.isDisabled === true ? { isDisabled: true } : {})}
                                />
                            </span>
                        )}
                    </dd>
                    {item.flag === undefined || isLoading ? null : (
                        <dd className="starci-core-description-flag" data-grammar-figure-flag={item.flag.tone}>
                            <Badge tone={item.flag.tone}>{item.flag.text}</Badge>
                        </dd>
                    )}
                    {item.meta === undefined ? null : (
                        <dd className="starci-core-description-meta" data-contract="FONT-2" {...(item.trend === undefined || isLoading ? {} : { "data-grammar-trend-tone": trendTone(item) })}>
                            {item.trend === undefined || isLoading ? null : (
                                <>
                                    <span className="starci-core-description-trend" data-grammar-trend={item.trend} aria-hidden="true"><Icon source={TREND_MARKS[item.trend]} usage="text" /></span>
                                    <span className="starci-core-visually-hidden">{item.trendLabel ?? TREND_WORDS[item.trend]}{". "}</span>
                                </>
                            )}
                            {isLoading ? pending(item.meta) : item.meta}
                        </dd>
                    )}
                    {item.trendChart === undefined ? null : (
                        <dd className="starci-core-description-trend-line">{item.trendChart}</dd>
                    )}
                </div>
                )
            })}
        </dl>
        </div>
    )
}
