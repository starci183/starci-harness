"use client"

import type { ReactNode } from "react"
import { withRegionLoading } from "../../regionScope.js"
import { Skeleton } from "../../leaf/Skeleton/index.js"
import type { NoChildren } from "../../tier.js"

/** Fact about the artwork itself: which ink the artwork is drawn in, so SpecimenCard selects a high-contrast surface. */
export type SpecimenArtworkInk = "dark" | "light" | "accent"

export type SpecimenCardArtworkProps = NoChildren & {
    readonly kind: "artwork"
    /** The approved brand lockup or artwork element displayed on the specimen surface. */
    readonly artwork: ReactNode
    /** Accessible name of the specimen (e.g. "Primary dark lockup"). */
    readonly label: string
    /** Which ink the artwork is drawn in (`"dark"` default); SpecimenCard chooses a high-contrast surface automatically. */
    readonly artworkInk?: SpecimenArtworkInk
    /** Optional short caption shown beneath the artwork. */
    readonly caption?: string
    readonly isLoading?: boolean
}

export type SpecimenCardTypeProps = NoChildren & {
    readonly kind: "type"
    /** Large display glyph sample (e.g. `"Aa"`), hidden from assistive tech because it is visual specimen chrome. */
    readonly glyph: string
    /** Real-language sample sentence rendered in the active typeface. */
    readonly sample: string
    /** Optional diacritic, numeral or character-set strip shown beneath the sample sentence. */
    readonly marks?: string
    /** Optional accessible name for the typography specimen region. */
    readonly label?: string
    readonly isLoading?: boolean
}

export type SpecimenCardProps = SpecimenCardArtworkProps | SpecimenCardTypeProps

/**
 * COMPOSITE - `SpecimenCard`: displays a brand artwork lockup on its approved semantic ground or a typography
 * specimen with its display glyph, sample sentence and character marks.
 */
const SpecimenCardInner = (props: SpecimenCardProps) => {
    const { kind, isLoading = false } = props
    if (isLoading) {
        return (
            <figure
                aria-hidden="true"
                className="starci-core-specimen-card"
                data-component="SpecimenCard"
                data-grammar-skeleton="true"
                data-grammar-specimen-kind={kind}
                data-tier="composite"
            >
                <Skeleton shape="text" lines={kind === "type" ? 3 : 2} />
            </figure>
        )
    }

    if (props.kind === "artwork") {
        const artworkInk = props.artworkInk ?? "dark"
        return (
            <figure
                className="starci-core-specimen-card"
                data-component="SpecimenCard"
                data-grammar-specimen-ink={artworkInk}
                data-grammar-specimen-kind="artwork"
                data-tier="composite"
                aria-label={props.label}
            >
                <div className="starci-core-specimen-card-stage">{props.artwork}</div>
                {props.caption === undefined ? null : (
                    <figcaption className="starci-core-specimen-card-caption">{props.caption}</figcaption>
                )}
            </figure>
        )
    }

    return (
        <figure
            className="starci-core-specimen-card"
            data-component="SpecimenCard"
            data-grammar-specimen-kind="type"
            data-tier="composite"
            aria-label={props.label}
        >
            <p className="starci-core-specimen-card-glyph" aria-hidden="true">
                {props.glyph}
            </p>
            <p className="starci-core-specimen-card-sample">{props.sample}</p>
            {props.marks === undefined ? null : (
                <p className="starci-core-specimen-card-marks">{props.marks}</p>
            )}
        </figure>
    )
}

/**
 * Use when a brand mark or a typeface is shown as a specimen; not for a picture: `Image`.
 *
 * Displays a brand artwork lockup on its approved ground or a typography specimen with sample text and marks.
 */
export const SpecimenCard = withRegionLoading(SpecimenCardInner)
