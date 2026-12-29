import raw from "virtual:starci-gallery/data"
import type { LoadedShapes } from "../load.ts"
import type { Model } from "../model.ts"

export interface GalleryData {
    readonly app: string
    readonly locale: string
    readonly devUrl: string | null
    /** Whether the reviews are shown: always on the live server, in a built gallery only when the app asks or the build is `full` (public.ts). */
    readonly showsReviews: boolean
    readonly model: Model
    /** The things of gallery/shapes (contexts/media/shape/shelves.yaml), empty when the gallery keeps none. */
    readonly shapes: readonly LoadedShapes[]
}

/** What the plugin's data module holds (vite.ts writes it as JSON). */
export const data = raw as GalleryData
