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

/** HeroUI's `variant` of a choice mark. */
export type ChoiceVariant = "primary" | "secondary"

const ChoiceVariantContext = createContext<ChoiceVariant>("secondary")

/** The HeroUI variant of a checkbox and a radio: `secondary` in Core, `primary` in Offset Pop. A field takes no variant: CSS paints it by its ground. */
export const useChoiceVariant = (): ChoiceVariant => useContext(ChoiceVariantContext)

/** Each Grammar root selects its family's item typography and the face of the reader's own message, including inside nested family scopes. */
export const CollectionItemFamilyProvider = ({ family, children }: { readonly family?: string | undefined; readonly children: ReactNode }) => (
    <CollectionItemContext.Provider value={family === "offset-pop" ? OFFSET_POP_DNA.collectionItem : STARCI_CORE_DNA.collectionItem}>
        <ChoiceVariantContext.Provider value={family === "offset-pop" ? "primary" : "secondary"}>
            <OwnMessageFaceContext.Provider value={family === "core" ? "soft" : "accent"}>{children}</OwnMessageFaceContext.Provider>
        </ChoiceVariantContext.Provider>
    </CollectionItemContext.Provider>
)

/** Shared collection renderers read their preview limits from the active DNA. */
export const useCollectionItemPresentation = (): CollectionItemPresentation => useContext(CollectionItemContext)
