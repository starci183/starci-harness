"use client"

import { createContext, useContext, type ReactNode } from "react"
import { STARCI_CORE_DNA } from "./dna.js"
import { OFFSET_POP_DNA } from "../offset-pop/dna.js"
import { OwnMessageFaceContext } from "./outgoingBubbleContext.js"

/** Item previews support one, two or three visible lines, or `wrap` to show every line; their full text remains accessible. */
export type ItemDescriptionLines = 1 | 2 | 3 | "wrap"

type CollectionItemPresentation = {
    readonly descriptionLines: Exclude<ItemDescriptionLines, "wrap">
}

const CollectionItemContext = createContext<CollectionItemPresentation>(STARCI_CORE_DNA.collectionItem)

/** HeroUI's `variant` of a field. */
export type FieldVariant = "primary" | "secondary"

const FieldVariantContext = createContext<FieldVariant>("secondary")

/** The HeroUI variant the Grammar's fields take: `secondary` (the sunken field, HeroUI's own paint) on every ground; Offset Pop keeps `primary`. */
export const useFieldVariant = (): FieldVariant => useContext(FieldVariantContext)

/** Each Grammar root selects its family's item typography and the face of the reader's own message, including inside nested family scopes. */
export const CollectionItemFamilyProvider = ({ family, children }: { readonly family?: string | undefined; readonly children: ReactNode }) => (
    <CollectionItemContext.Provider value={family === "offset-pop" ? OFFSET_POP_DNA.collectionItem : STARCI_CORE_DNA.collectionItem}>
        <FieldVariantContext.Provider value={family === "offset-pop" ? "primary" : "secondary"}>
            <OwnMessageFaceContext.Provider value={family === "core" ? "soft" : "accent"}>{children}</OwnMessageFaceContext.Provider>
        </FieldVariantContext.Provider>
    </CollectionItemContext.Provider>
)

/** Shared collection renderers read their preview limits from the active DNA. */
export const useCollectionItemPresentation = (): CollectionItemPresentation => useContext(CollectionItemContext)
