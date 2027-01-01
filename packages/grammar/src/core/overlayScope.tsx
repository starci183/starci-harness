"use client"

import { useLayoutEffect, useRef, useState } from "react"
import type { PresentationState } from "../common/state.js"
import { GRAMMAR_ROOT_SELECTOR } from "./grammarRootSelector.js"

/**
 * Where an overlay's portal lands: the nearest Grammar root around the element that invoked it.
 *
 * Overlays (dialog, drawer, popover, menu) are portalled by React Aria. Its default target is
 * `document.body`, which is OUTSIDE `.grammar-common-root[data-grammar-family]`: every family
 * selector, every family token (`--offset-pop-*`, `--starci-core-*`) and
 * the forced-colors mapping would silently stop applying to the overlay surface. Portalling into the
 * nearest root keeps the overlay a DOM descendant of the same scope as its trigger, so family CSS,
 * and inherited custom properties all still resolve. Nested roots resolve to
 * the innermost one. With no Grammar root at all the body is used, which is React Aria's default. Client code only: it walks the page's elements.
 */
export const resolveOverlayContainer = (anchor: Element | null): Element | null => {
    if (anchor === null) return null
    return anchor.closest(GRAMMAR_ROOT_SELECTOR) ?? anchor.ownerDocument.body
}

/**
 * Renders an inert in-place anchor and resolves the overlay portal container from it.
 *
 * The container is `null` until the anchor has mounted, so an overlay never renders into the body
 * for one frame before moving into its scope (`defaultOpen` included). Server markup contains only
 * the hidden anchor. Once the container is known the anchor has done its work and leaves the page, before the
 * first paint: a closed overlay leaves nothing behind that a neighbour or a `:last-child` rule would count.
 */
export const useOverlayContainer = (component: string) => {
    const anchorRef = useRef<HTMLSpanElement>(null)
    const [container, setContainer] = useState<Element | null>(null)
    useLayoutEffect(() => {
        // Shown again after a Suspense or an Activity hid it, the effect runs with the anchor already gone: the container stands.
        if (anchorRef.current !== null) setContainer(resolveOverlayContainer(anchorRef.current))
    }, [])
    const anchor = container === null ? <span ref={anchorRef} hidden data-grammar-overlay-anchor={component} /> : null
    return { anchor, container } as const
}

/** Open-state props shared by every trigger-owned overlay. Controlled when `isOpen` is present. */
export type OverlayOpenState = {
    readonly isOpen?: boolean
    readonly defaultOpen?: boolean
    readonly onOpenChange?: (isOpen: boolean) => void
}

export const overlayOpenProps = ({ isOpen, defaultOpen, onOpenChange }: OverlayOpenState) => ({
    ...(isOpen === undefined ? {} : { isOpen }),
    ...(defaultOpen === undefined ? {} : { defaultOpen }),
    ...(onOpenChange === undefined ? {} : { onOpenChange }),
})

/** Vendor status vocabulary used by HeroUI alert, meter and alert-dialog parts. */
export type VendorStatus = "default" | "accent" | "success" | "warning" | "danger"

/** Map a render-neutral PresentationState onto the vendor status vocabulary. */
export const vendorStatusFor = (tone: PresentationState): VendorStatus => {
    if (tone === "affirmative") return "success"
    if (tone === "cautionary") return "warning"
    if (tone === "negative") return "danger"
    if (tone === "informative") return "accent"
    return "default"
}

/**
 * How a trigger-less overlay is composed.
 *
 * HeroUI's Dialog, AlertDialog and Drawer roots are React Aria `DialogTrigger`s, which wrap their children in a
 * `PressResponder`. A controlled overlay with no `trigger` has no pressable child — and a hidden stand-in button has
 * no accessible name, so React Aria warns about it. The trigger-less composition therefore mounts no root at all:
 * `Backdrop`/`Content`/`Dialog` render directly with the open-state props on the `Backdrop` (React Aria's
 * `ModalOverlay`), which owns `useOverlayTriggerState` itself when no trigger context exists and provides
 * `OverlayTriggerStateContext` to the content — the same `close` render prop and drag-to-dismiss a trigger-driven
 * overlay gets. `resolveTriggerlessOpenProps` picks the props the backdrop needs in that shape.
 */
export const resolveTriggerlessOpenProps = (trigger: unknown, openState: OverlayOpenState) =>
    trigger === undefined ? overlayOpenProps(openState) : {}
