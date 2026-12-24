"use client"

import { useRegionOwnsBusy, withRegionLoading } from "../../regionScope.js"
import type { ReactNode } from "react"
import { Avatar } from "../../leaf/Avatar/index.js"
import { Icon, type IconSource } from "../../leaf/Icon/index.js"
import { SkeletonPlaceholder } from "../../leaf/Skeleton/index.js"
import { useInHeaderMeta } from "../../headerMetaContext.js"
import type { AvatarData } from "../../surfaceCardData.js"
import type { NoChildren } from "../../tier.js"
import { keepUnit } from "../../textMeasure.js"

/**
 * The lead of a fact item: either a 16px control glyph or a 24px avatar of the person or agent the fact names.
 * One of the two, never both.
 */
export type DescriptionListLead =
    | { readonly icon: IconSource; readonly avatar?: never }
    | { readonly avatar: AvatarData; readonly icon?: never }

export type DescriptionListItem = {
    readonly id: string
    /** The fact's label (e.g. "Agent", "Accounts"). Optional when the item carries a `lead` or stands in a header `meta` slot. */
    readonly term?: ReactNode
    /** Optional leading mark (16px glyph or 24px avatar) identifying who or what the fact is about. */
    readonly lead?: DescriptionListLead
    readonly description: ReactNode
}

export type DescriptionListLayout = "columns" | "stacked" | "grid"

export type DescriptionListProps = NoChildren & {
    /**
     * `columns` pairs each term with its value on one row and falls back to `stacked` below 16rem of the list's own width (a phone-wide drawer keeps the pairs side by side);
     * `stacked` always puts the value under its term; `grid` (0.48.0) is a block of facts, each a 12px term over its 16px value, wrapping into as many columns as the width fits (no separators).
     */
    readonly layout?: DescriptionListLayout
    readonly items: ReadonlyArray<DescriptionListItem>
    /** Draw a separator between pairs. Default: yes, and no in the compact density or inside a header `meta` slot. */
    readonly isDivided?: boolean
    /**
     * `compact`: the detail of an item in a side pane or a card (a 9rem term column, 13px rows about 28px tall, no separators);
     * `default`: a settings or summary list with room around each pair.
     */
    readonly density?: "default" | "compact"
    /**
     * Unresolved values (knowledge STATE-8): every `term` stays real text; each `description` is laid out unseen under a
     * shimmer bar, so every pair keeps its ready size (skeleton parity). The list is `aria-busy`.
     */
    readonly isLoading?: boolean
}

/**
 * Term/value pairs (details, metadata, settings summaries) as a real `<dl>`. Inside a `PageHeader` or `PaneHeader`
 * `meta` slot (`HeaderMetaContext`), renders as an inline wrapping strip of labelled facts (`term · description`) with
 * optional icon or avatar leads. Key figures are not pairs: a strip of them is `Section kind="figures"`, the ribbon,
 * which owns the cells, the lines between them and the figure scale.
 * Contract: HIERARCHY-3 (term precedes value in source and paint), TRUTH-1 (no tone carrier on facts).
 */
const DescriptionListInner = (props: DescriptionListProps) => {
    const { density = "default", isLoading = false, layout = "columns" } = props
    const ownsBusy = useRegionOwnsBusy()
    const inHeaderMeta = useInHeaderMeta()
    const isDivided = props.isDivided ?? (!inHeaderMeta && density === "default" && layout !== "grid")
    // Skeleton parity: a loading value is laid out unseen under the shimmer, so the pair keeps the ready value's box.
    const pending = (value: ReactNode) => <SkeletonPlaceholder>{value}</SkeletonPlaceholder>
    return (
        <dl
            className="starci-core-description-list"
            data-component="DescriptionList"
            data-contract="HIERARCHY-3 TRUTH-1"
            data-tier="composite"
            {...(isLoading ? { "data-loading": "true", ...(ownsBusy ? {} : { "aria-busy": true }) } : {})}
            data-grammar-description-layout={layout}
            data-grammar-description-divided={isDivided ? "true" : "false"}
            data-grammar-description-density={density}
            {...(inHeaderMeta ? { "data-grammar-in-header-meta": "true" } : {})}
        >
            {props.items.map((item) => {
                const avatar = item.lead?.avatar
                const leadNode = item.lead === undefined ? null : avatar !== undefined ? (
                    <Avatar
                        size="sm"
                        name={avatar.name}
                        isDecorative
                        isLoading={isLoading}
                        {...(avatar.src === undefined ? {} : { src: avatar.src })}
                        {...(avatar.seed === undefined ? {} : { seed: avatar.seed })}
                        {...(avatar.kind === undefined ? {} : { kind: avatar.kind })}
                        {...(avatar.tone === undefined ? {} : { tone: avatar.tone })}
                        {...(avatar.shape === undefined ? {} : { shape: avatar.shape })}
                        {...(avatar.mark === undefined ? {} : { mark: avatar.mark })}
                    />
                ) : (
                    <Icon source={item.lead.icon} usage="control" isLoading={isLoading} />
                )
                return (
                    <div key={item.id} className="starci-core-description-pair" data-grammar-description-pair="true">
                        {leadNode === null || item.term !== undefined ? null : <span className="starci-core-description-lead">{leadNode}</span>}
                        {item.term === undefined ? null : (
                            <dt className="starci-core-description-term" {...(leadNode === null ? {} : { "data-grammar-description-led": "true" })}>
                                {leadNode === null ? null : <span className="starci-core-description-lead">{leadNode}</span>}
                                {inHeaderMeta ? <>{item.term} ·</> : item.term}
                            </dt>
                        )}
                        <dd className="starci-core-description-value">{isLoading ? pending(keepUnit(item.description)) : keepUnit(item.description)}</dd>
                    </div>
                )
            })}
        </dl>
    )
}

/**
 * Term/value pairs (details, metadata, settings summaries) as a real `<dl>`. Key figures are not pairs: a strip of
 * them is `Section kind="figures"`, the ribbon, which owns the cells, the lines between them and the figure scale.
 * Contract: HIERARCHY-3 (term precedes value in source and paint), TRUTH-1 (no tone carrier on facts).
 */
export const DescriptionList = withRegionLoading(DescriptionListInner)
