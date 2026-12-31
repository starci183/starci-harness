import { VisuallyHidden } from "../../../core/leaf/VisuallyHidden/index.js"
import { Text } from "../../../core/leaf/Text/index.js"
import type { NoChildren } from "../../../core/tier.js"

/** The silhouette of a sticker; the empty place already shows it, so the reader sees what will land there. */
export type StickerShape = "hexagon" | "diamond" | "circle" | "shield" | "burst"

/** The palette token a stuck sticker is filled with. */
export type StickerTone = "accent" | "success" | "warning"

export type Sticker = {
    readonly id: string
    /** What this sticker stands for (a lesson's name). Read by a screen reader. */
    readonly label: string
    /** A very short mark on the sticker ("if", "for"), at most four characters. */
    readonly glyph: string
    readonly shape: StickerShape
    readonly tone: StickerTone
}

export type StickerAlbumProps = NoChildren & {
    /** The stickers of ONE chapter, in order: at most six. A longer chapter is a `Progress`. */
    readonly items: readonly Sticker[]
    /** The ids of the stickers already earned. */
    readonly earned: readonly string[]
    /** The caption under the row and the list's name ("Chapter 2: 2 of 5"). */
    readonly label: string
    /** Unresolved: the same row, every place empty. */
    readonly isLoading?: boolean
    /** The words a screen reader hears after a sticker's name. Default: `{ earned: "earned", missing: "not yet earned" }`. */
    readonly labels?: { readonly earned?: string; readonly missing?: string }
}

const STICKER_LIMIT = 6

const SHAPES: Readonly<Record<StickerShape, string>> = {
    hexagon: "M17 6H43L57 30L43 54H17L3 30Z",
    diamond: "M30 2L58 30L30 58L2 30Z",
    circle: "M30 3C45 3 57 15 57 30S45 57 30 57S3 45 3 30S15 3 30 3Z",
    shield: "M6 7H54V32C54 46 42 54 30 58C18 54 6 46 6 32Z",
    burst: "M30 1L39 14L55 11L50 27L60 39L45 43L42 58L30 49L18 58L15 43L0 39L10 27L5 11L21 14Z",
}

const Shape = ({ shape, part }: { readonly shape: StickerShape; readonly part: string }) => <path className={`starci-offset-pop-sticker-${part}`} d={SHAPES[shape]} />

const Art = ({ sticker, isStuck }: { readonly sticker: Sticker; readonly isStuck: boolean }) => (
    <span className="starci-offset-pop-sticker-art" data-grammar-sticker-art={isStuck ? "stuck" : "empty"} data-grammar-sticker-tone={sticker.tone} aria-hidden="true">
        <svg viewBox="-4 -4 68 68" focusable="false">
            {isStuck
                ? (["shadow", "rim", "fill"] as const).map((part) => <Shape key={part} shape={sticker.shape} part={part} />)
                : <Shape shape={sticker.shape} part="hole" />}
        </svg>
        <span className="starci-offset-pop-sticker-glyph">{sticker.glyph}</span>
    </span>
)

/** The album's drawing. `landingId` is the sticker `FinishScreen` sticks on in front of the reader. Not exported from the family entry. */
export const StickerSheet = ({ items, earned, label, isLoading = false, labels, landingId }: StickerAlbumProps & { readonly landingId?: string }) => {
    if (items.length > STICKER_LIMIT && process.env.NODE_ENV !== "production") {
        throw new Error(`StickerAlbum holds at most ${String(STICKER_LIMIT)} stickers, the chapter given has ${String(items.length)}: show a longer chapter with Progress.`)
    }
    const words = { earned: labels?.earned ?? "earned", missing: labels?.missing ?? "not yet earned" }
    return (
        <div data-tier="composite" data-component="StickerAlbum" className="starci-offset-pop-album" {...(isLoading ? { "aria-busy": true, "data-loading": "true" } : {})}>
            <ol aria-label={label} className="starci-offset-pop-album-row">
                {items.map((sticker) => {
                    const isEarned = !isLoading && earned.includes(sticker.id)
                    const isLanding = isEarned && sticker.id === landingId
                    return (
                        <li key={sticker.id} className="starci-offset-pop-sticker" data-grammar-sticker={isLanding ? "landing" : isEarned ? "earned" : "missing"}>
                            {isLoading ? <Art sticker={{ ...sticker, glyph: "" }} isStuck={false} /> : (
                                <>
                                    {isEarned && !isLanding ? null : <Art sticker={sticker} isStuck={false} />}
                                    {isEarned ? <Art sticker={sticker} isStuck /> : null}
                                    <VisuallyHidden>{`${sticker.label}: ${isEarned ? words.earned : words.missing}`}</VisuallyHidden>
                                </>
                            )}
                        </li>
                    )
                })}
            </ol>
            <Text role="body" isLoading={isLoading}>{label}</Text>
        </div>
    )
}

/**
 * COMPOSITE - `StickerAlbum` (Offset Pop): the progress of one chapter. Each thing done is a sticker in its place; what is left is the outline of the
 * sticker to come. The album is the measure: no points and no coins.
 * Use when a chapter has at most six things to earn; not when it is longer: `Progress` (`steps` while they are counted at a glance, else `value`).
 */
export const StickerAlbum = (props: StickerAlbumProps) => <StickerSheet {...props} />
