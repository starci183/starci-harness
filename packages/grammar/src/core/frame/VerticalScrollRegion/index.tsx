import { createElement, type AriaAttributes, type AriaRole, type ComponentProps, type CSSProperties, type ReactNode, type Ref } from "react"
import { ScrollShadow } from "@heroui/react"

/**
 * Which overflow answer this region gives for its one axis.
 *
 * `always` is the region standing on its own: the block axis scrolls, full stop (OVERFLOW-3).
 * `needed` is that same one axis scrolling only where the content actually overflows (OVERFLOW-4).
 * The region is the node that carries the stamp, so the owner has to be able to say which of the two
 * it is; a `data-contract` passed in was, and still is, silently replaced by this element's own.
 */
export type VerticalScrollRegionOverflow = "always" | "needed"

/**
 * @deprecated Since 0.64.18 (full white) the region never paints a tone: it shows the one white ground it stands on, and `background` is
 * accepted and draws exactly like `surface`. Drop the prop.
 */
export type VerticalScrollRegionTone = "surface" | "background"

export type VerticalScrollRegionProps = AriaAttributes & {
    readonly children: ReactNode
    readonly id?: string
    readonly role?: AriaRole
    readonly lang?: string
    readonly dir?: "ltr" | "rtl" | "auto"
    readonly tabIndex?: number
    readonly "data-testid"?: string
    readonly isScrollable: boolean
    /**
     * The element the region renders when it is NOT scrollable. A list owner passes `ul`/`ol` so its
     * `<li>` rows have a real list parent; when scrollable the region is HeroUI's ScrollShadow `div`,
     * and the owner gives it `role="list"` instead.
     */
    readonly as?: "div" | "ul" | "ol"
    /**
     * Keyboard reachability of a scrolling region (WCAG 2.1.1, axe `scrollable-region-focusable`).
     * Default `true`: a scrollable region joins the Tab order (`tabIndex=0`) so its content can be
     * scrolled without a pointer, and a region named by `aria-label`/`aria-labelledby` is exposed as
     * `role="region"` unless the owner passes its own role. Pass `false` only when every scrolled
     * item is itself focusable (a tab strip, an input group), so the region adds no empty stop.
     */
    readonly isFocusable?: boolean
    /** Hide scrollbar chrome by default while retaining wheel, touch and keyboard scrolling. */
    readonly hideScrollBar?: boolean
    /** The region's own overflow answer; the stamp and the render both follow it. */
    readonly overflow?: VerticalScrollRegionOverflow
    /** @deprecated Since 0.64.18 it paints nothing in either value (full white); kept so no app breaks. */
    readonly tone?: VerticalScrollRegionTone
}

/**
 * The attributes that make a scrolling region keyboard-reachable and, when named, a navigable
 * region. Shared by every Common scroll owner so the rule is stated once.
 */
export const scrollRegionFocusProps = (
    props: Pick<ComponentProps<"div">, "aria-label" | "aria-labelledby" | "role" | "tabIndex">,
    isFocusable: boolean,
): Pick<ComponentProps<"div">, "role" | "tabIndex"> => {
    if (!isFocusable) return {}
    const isNamed = props["aria-label"] !== undefined || props["aria-labelledby"] !== undefined
    const role = props.role ?? (isNamed ? "region" : undefined)
    return { tabIndex: props.tabIndex ?? 0, ...(role === undefined ? {} : { role }) }
}

/**
 * What a Grammar frame passes when it draws a scroll region inside its own anatomy: the public props and the class and style
 * its stylesheet names. An app never sees them; `VerticalScrollRegion` takes neither.
 */
export type VerticalScrollRegionPartProps = VerticalScrollRegionProps & {
    readonly className?: string | undefined
    readonly style?: CSSProperties | undefined
    readonly ref?: Ref<HTMLDivElement> | undefined
    readonly [data: `data-${string}`]: string | undefined
}

/** The region as a frame's own part, with the class and style its stylesheet names. */
export const VerticalScrollRegionPart = (props: VerticalScrollRegionPartProps) => {
    const { children, isScrollable, as: Element = "div", isFocusable = true, hideScrollBar = true, overflow = "always", tone: _deprecatedTone, ...regionProps } = props
    const contract = overflow === "needed" ? "MEASURE-7 OVERFLOW-4" : "MEASURE-7 OVERFLOW-3"
    const component = regionProps["data-component"] ?? "VerticalScrollRegion"
    const tier = regionProps["data-tier"] ?? "frame"
    return isScrollable
        ? <ScrollShadow {...regionProps} {...scrollRegionFocusProps(regionProps, isFocusable)} data-component={component} data-tier={tier} data-contract={contract} data-grammar-overflow={overflow} data-grammar-scroll-region="vertical" hideScrollBar={hideScrollBar} orientation="vertical">{children}</ScrollShadow>
        : createElement(Element, { ...regionProps, "data-component": component, "data-tier": tier }, children)
}

/** Use HeroUI's Vertical ScrollShadow without making consumers own its DOM contract. */
export const VerticalScrollRegion = (props: VerticalScrollRegionProps) => (
    <VerticalScrollRegionPart {...props} data-component="VerticalScrollRegion" data-tier="frame" />
)
