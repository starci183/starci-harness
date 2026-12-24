import type { MediaSourceRef } from "./mediaSource.js"
import type { ImageRendition } from "./index.js"

// The source set of an image's renditions: plain values, which a server component can read too.

/** The `srcset` value of a list of renditions, with the URL each resolves to; renditions that resolve to nothing are left out. */
export const renditionSrcSet = (renditions: readonly ImageRendition[], urlOf: (source: MediaSourceRef) => string | null): string | undefined => {
    const parts = renditions.flatMap((rendition) => {
        const url = urlOf(rendition)
        if (url === null) return []
        return [`${url} ${rendition.width === undefined ? `${rendition.density}x` : `${rendition.width}w`}`]
    })
    return parts.length === 0 ? undefined : parts.join(", ")
}
