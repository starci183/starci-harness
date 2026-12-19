"use client"

import { useId, type ReactNode } from "react"
import { Link, type LinkKind } from "../../leaf/Link/index.js"
import { LinkHostContext } from "../../linkHostContext.js"
import type { NoChildren } from "../../tier.js"

export type FooterLink = {
    readonly id: string
    readonly label: string
    readonly href: string
    readonly kind?: LinkKind
    readonly isCurrent?: boolean
}

export type FooterLinkGroup = {
    readonly id: string
    readonly label: string
    readonly links: ReadonlyArray<FooterLink>
}

/** How many columns the link directory has at the full width: it steps down to 3 from 48rem and to 2 below (a phone), whatever it is. */
export type FooterColumns = 2 | 3 | 4 | 5 | 6

/** Where the brand block stands: `start` (default) beside the directory, `last` under it, across the whole width, after a hairline. */
export type FooterBrandPlacement = "start" | "last"

/** The tone of the directory's links: `default` the foreground; `muted` the muted ink at rest and the foreground on hover. */
export type FooterLinkTone = "default" | "muted"

export type FooterProps = NoChildren & {
    /** Names the footer's link landmark, e.g. "Footer". Required when `groups` are present. */
    readonly label?: string
    /** App-owned identity and short statement. */
    readonly brand?: ReactNode
    readonly groups?: ReadonlyArray<FooterLinkGroup>
    /** Legal line, copyright, locale switcher: the closing row. */
    readonly legal?: ReactNode
    /** App-owned assistive hint for external links, e.g. that they open a new tab. */
    readonly externalHint?: string
    /** The directory's columns at the full width (0.64.80). Omitted, it fits as many 9rem columns as the room holds. It steps down to 3 columns from 48rem and to 2 below that. */
    readonly columns?: FooterColumns
    /** Where the brand block stands (0.64.80), `start` by default. In source order it stays the first part whatever the placement: only its place on the screen changes. */
    readonly brandPlacement?: FooterBrandPlacement
    /** The tone of the directory's links (0.64.80), `default` by default. */
    readonly linkTone?: FooterLinkTone
}

/**
 * The page footer (`<footer>`, the contentinfo landmark at page level): brand, grouped link
 * directories that reflow from columns to one column at narrow widths, free content and a legal
 * row. Links are Common `Link`s of `variant="plain"` (0.37.22, the red budget: a standalone navigation link is the foreground colour, never the accent), so the current page keeps `aria-current="page"`.
 * Contract: directory HIERARCHY-3 (reflow keeps source order), link list A11Y-4 CTA-2 (named list of destinations).
 */
export const Footer = ({ label, brand, groups = [], legal, externalHint, columns, brandPlacement = "start", linkTone = "default" }: FooterProps) => {
    const idPrefix = useId()
    return (
        <footer
            className="starci-core-footer"
            data-component="Footer"
            data-tier="composite"
            {...(columns === undefined ? {} : { "data-grammar-footer-columns": columns })}
            {...(brandPlacement === "last" ? { "data-grammar-footer-brand-placement": "last" } : {})}
            {...(linkTone === "muted" ? { "data-grammar-footer-link-tone": "muted" } : {})}
        >
            {brand === undefined && groups.length === 0 ? null : (
                <div className="starci-core-footer-main">
                    {brand === undefined ? null : <div className="starci-core-footer-brand" data-grammar-footer-brand="true">{brand}</div>}
                    {groups.length === 0 ? null : (
                        <LinkHostContext.Provider value={{ kind: "footer", tone: linkTone }}>
                            <nav aria-label={label} className="starci-core-footer-directory" data-contract="HIERARCHY-3" data-grammar-footer-directory="true">
                                {groups.map((group) => {
                                    const headingId = `${idPrefix}-${group.id}`
                                    return (
                                        <div key={group.id} className="starci-core-footer-group" data-grammar-footer-group="true">
                                            <p className="starci-core-footer-group-label" id={headingId}>{group.label}</p>
                                            <ul aria-labelledby={headingId} className="starci-core-footer-links" data-contract="A11Y-4 CTA-2">
                                                {group.links.map((link) => (
                                                    <li key={link.id}>
                                                        <Link
                                                            href={link.href}
                                                            variant="plain"
                                                            isCurrent={link.isCurrent === true}
                                                            kind={link.kind ?? "internal"}
                                                            visited="uniform"
                                                            {...(externalHint === undefined ? {} : { externalHint })}
                                                        >
                                                            {link.label}
                                                        </Link>
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    )
                                })}
                            </nav>
                        </LinkHostContext.Provider>
                    )}
                </div>
            )}
            {legal === undefined ? null : (
                <LinkHostContext.Provider value={{ kind: "footer-legal" }}>
                    <div className="starci-core-footer-legal" data-grammar-footer-legal="true">{legal}</div>
                </LinkHostContext.Provider>
            )}
        </footer>
    )
}
