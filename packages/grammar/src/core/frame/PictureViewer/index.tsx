"use client"

import { useEffect, useState } from "react"
import { IconButton } from "../../leaf/IconButton/index.js"
import { Button } from "../../leaf/Button/index.js"
import { HeroChevronLeft, HeroChevronRight } from "../../leaf/Icon/heroicons.js"
import { Dialog } from "../Dialog/index.js"
import type { NoChildren } from "../../tier.js"

/** One picture of a set: its file, what it shows, its name in the head and, when it says more, the words under it. */
export type ViewerPicture = {
    readonly id: string
    readonly title: string
    readonly src: string
    /** Required. Pass "" only for a purely decorative picture. */
    readonly alt: string
    readonly caption?: string
}

export type PictureViewerLabels = {
    readonly close: string
    readonly previous: string
    readonly next: string
    /** The button that stands the picture at the file's own size, where it scrolls. */
    readonly actualSize: string
    /** The same button after that: the whole picture fits the window again. */
    readonly fit: string
}

export type PictureViewerProps = NoChildren & {
    /** The set, in its order. */
    readonly pictures: ReadonlyArray<ViewerPicture>
    /** The picture on screen; `null` (or an id that is not in the set) keeps the viewer closed. */
    readonly openId: string | null
    /** The reader moved to another picture of the set, or closed it (`null`): the set they came from is under it. */
    readonly onOpenChange: (id: string | null) => void
    /** The words of its controls, in the app's language. */
    readonly labels: PictureViewerLabels
}

/**
 * Use when a set of pictures is looked at one by one; not when a single one only opens larger: `Image zoom`.
 *
 * FRAME - `PictureViewer`: a set of pictures looked at one by one, over the whole window. The head holds the picture's name, its place in the set, previous and next
 * and the size button; the words of the picture stand under it. The left and right arrow keys move through the set, Escape and the close return to where the set is.
 * A single picture that only opens larger is `Image zoom`.
 */
export const PictureViewer = ({ pictures, openId, onOpenChange, labels }: PictureViewerProps) => {
    const [isActual, setActual] = useState(false)
    const index = pictures.findIndex((picture) => picture.id === openId)
    const picture = index < 0 ? undefined : pictures[index]
    const previous = index > 0 ? pictures[index - 1] : undefined
    const next = index >= 0 ? pictures[index + 1] : undefined
    useEffect(() => {
        if (picture === undefined) return undefined
        const move = (event: KeyboardEvent) => {
            const target = event.key === "ArrowLeft" ? previous : event.key === "ArrowRight" ? next : undefined
            if (target === undefined) return
            event.preventDefault()
            onOpenChange(target.id)
        }
        // Capture: the dialog keeps its own keys, and a picture wider than the window must not scroll on the key that turns it.
        window.addEventListener("keydown", move, true)
        return () => window.removeEventListener("keydown", move, true)
    }, [picture, previous, next, onOpenChange])
    if (picture === undefined) return null
    return (
        <Dialog
            isOpen
            onOpenChange={(isOpen) => { if (!isOpen) onOpenChange(null) }}
            size="full"
            title={picture.title}
            closeLabel={labels.close}
            tools={(
                <>
                    {pictures.length < 2 ? null : (
                        <>
                            <IconButton variant="border" label={labels.previous} source={HeroChevronLeft} isDisabled={previous === undefined} onPress={() => { if (previous !== undefined) onOpenChange(previous.id) }} />
                            <span className="starci-core-picture-viewer-place" aria-live="polite">{index + 1} / {pictures.length}</span>
                            <IconButton variant="border" label={labels.next} source={HeroChevronRight} isDisabled={next === undefined} onPress={() => { if (next !== undefined) onOpenChange(next.id) }} />
                        </>
                    )}
                    <Button variant="border" onPress={() => setActual(!isActual)}>{isActual ? labels.fit : labels.actualSize}</Button>
                </>
            )}
        >
            <figure className="starci-core-picture-viewer" data-component="PictureViewer" data-tier="frame" data-grammar-picture-size={isActual ? "actual" : "fit"}>
                <div className="starci-core-picture-viewer-stage">
                    <img key={picture.id} alt={picture.alt} className="starci-core-picture-viewer-image" decoding="async" src={picture.src} />
                </div>
                {picture.caption === undefined ? null : <figcaption className="starci-core-picture-viewer-caption">{picture.caption}</figcaption>}
            </figure>
        </Dialog>
    )
}
