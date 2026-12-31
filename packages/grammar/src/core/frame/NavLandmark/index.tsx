import type { AriaAttributes, ReactNode } from "react"

/** `bar` clusters the links in a roomy top bar; `scrolling` keeps one tight row that scrolls sideways when narrow. */
export type NavLandmarkLayout = "bar" | "scrolling"

export type NavLandmarkProps = Omit<AriaAttributes, "aria-label" | "aria-labelledby"> & {
    readonly id?: string
    readonly lang?: string
    readonly dir?: "ltr" | "rtl" | "auto"
    readonly "data-testid"?: string
    /** The landmark's accessible name, so a screen reader can tell this navigation from another. */
    readonly label: string
    /** How the links are laid out. */
    readonly layout: NavLandmarkLayout
    /** The links of the navigation. */
    readonly children: ReactNode
}

/**
 * Use when a row of links is a navigation of its own; not when `TopBar` or `Page` already draws it.
 *
 * A named navigation landmark: a real `<nav>` that holds a row of links and draws no surface of its own.
 * Use `TopBar` (its `navigation` and `subnavigation`) or `Page` (its `header.breadcrumbs`) when the navigation has its own anatomy.
 */
export const NavLandmark = (props: NavLandmarkProps) => {
    const { label, layout, children, ...rest } = props
    return (
        <nav
            {...rest}
            aria-label={label}
            className={"starci-core-nav-landmark"}
            data-component="NavLandmark"
            data-grammar-nav-layout={layout}
            data-tier="frame"
        >
            {children}
        </nav>
    )
}
