import raw from "virtual:starci-gallery/data"
import type { Board } from "../board.ts"
import type { LoadedShapes } from "../load.ts"
import type { Model } from "../model.ts"

export interface GalleryData {
    readonly app: string
    readonly locale: string
    readonly devUrl: string | null
    /** A built gallery behind an address: pictures and names, no review (public.ts). */
    readonly isPublic: boolean
    readonly model: Model
    /** The design board (PROJECT-GALLERY-9), null when the gallery keeps no board.yaml. */
    readonly board: Board | null
    /** The things of gallery/shapes (PROJECT-GALLERY-11), empty when the gallery keeps none. */
    readonly shapes: readonly LoadedShapes[]
}

/** What the plugin's data module holds (vite.ts writes it as JSON). */
export const data = raw as GalleryData
