import raw from "virtual:starci-gallery/data"
import type { LoadedShapes } from "../shape.ts"

export interface GalleryData {
    readonly app: string
    readonly locale: string
    /** Whether the reviews are shown: always on the live server, in a built gallery only when the app asks. */
    readonly showsReviews: boolean
    /** The things of the records beside the components (contexts/app/brand.md). */
    readonly shapes: readonly LoadedShapes[]
}

/** What the plugin's data module holds (site/book.ts writes it as JSON). */
export const data = raw as GalleryData
