// What `fe/gallery/gallery.config.ts` holds: only what the package cannot find in the tree by itself.

export interface GalleryUser {
    readonly id: string
    readonly email: string
    readonly name: string
}

export interface GalleryAppConfig {
    /** A module of `fe/gallery/` whose default export is the messages, where the app joins its message files in its own code. */
    readonly words?: string
    /** A module that exports `Providers`, where the app's provider stack is not `src/app/[locale]/providers.tsx`; a path from the app's folder, or from `fe/gallery/` when it starts with `./`. */
    readonly providers?: string
}

export interface GalleryConfig {
    /** The name people know the product by. */
    readonly title: string
    /** The one language the book is drawn in. */
    readonly locale: string
    readonly timeZone?: string
    /** Public values that change what is drawn; every other `NEXT_PUBLIC_*` answers nothing. */
    readonly env?: Readonly<Record<string, string>>
    /** Who is signed in for the samples. */
    readonly user?: GalleryUser
    readonly apps?: Readonly<Record<string, GalleryAppConfig>>
    /** Keeps the reviews and the reasons in the built folder, which whoever has its address can read; default false. `live` always shows them. */
    readonly publicReviews?: boolean
}

/** The config of an app's gallery, typed. */
export const defineGallery = (config: GalleryConfig): GalleryConfig => config
