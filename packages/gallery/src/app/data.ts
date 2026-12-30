import raw from "virtual:starci-gallery/data"
import type { Model } from "../model.ts"
import type { LoadedShapes } from "../shape.ts"

export interface GalleryData {
    readonly app: string
    readonly locale: string
    readonly devUrl: string | null
    /** Whether the reviews are shown: always on the live server, in a built gallery only when the app asks or the build is `full` (public.ts). */
    readonly showsReviews: boolean
    readonly model: Model
    /** The things of the records beside the components (contexts/media/shape/shelves.yaml), empty in a gallery of screens. */
    readonly shapes: readonly LoadedShapes[]
}

/** What the plugin's data module holds (vite.ts writes it as JSON). */
export const data = raw as GalleryData
