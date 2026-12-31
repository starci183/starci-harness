"use client"

import { Button as HeroButton } from "@heroui/react"
import { createContext, useContext, useSyncExternalStore, type AriaAttributes, type AriaRole, type ReactNode } from "react"
import { BadgeHostContext } from "../../badgeHostContext.js"
import { GroundScope } from "../../groundContext.js"
import { Stand } from "../../standingContext.js"
import { SurfaceNesting } from "../../surfaceContext.js"
import { Badge } from "../../leaf/Badge/index.js"
import { OverlayCountContext } from "../../overlayCountContext.js"
import { IconButton, iconButtonBadgeText } from "../../leaf/IconButton/index.js"
import { glyphSource, type GlyphName } from "../../leaf/Icon/glyphs.js"
import type { DropdownMenuItem } from "../../branch/DropdownMenu/index.js"
import type { NavigationBadgeTone } from "../../navigationBadgeTone.js"
import type { NoChildren } from "../../tier.js"
import { TopBarFitRow, type TopBarActionItem, type TopBarNavigationItem } from "./TopBarFit.js"

export type { TopBarActionItem, TopBarNavigationItem } from "./TopBarFit.js"

export type TopBarMenu = {
    readonly icon: ReactNode
    readonly openLabel: string
    readonly closeLabel: string
    readonly isOpen: boolean
    readonly onOpenChange: (isOpen: boolean) => void
    /** Id of the drawer/menu region the trigger opens (`aria-controls`). */
    readonly controls?: string
    /** `compact` shows the trigger only below 48rem, where `navigation` leaves the bar. */
    readonly visibility?: "compact" | "always"
    /** A count on the trigger (0.64.50), as a navigation count: the sum of what waits inside the menu it opens; 0 or absent draws none. */
    readonly badge?: number | string
    /** The count's words ("3 waiting"); the trigger's name carries them. */
    readonly badgeLabel?: string
    readonly badgeTone?: NavigationBadgeTone
}

/**
 * An app-owned command in the bar's end cluster (0.37.15), before the app's fixed cluster (language, theme, account): a round outline icon button of the same kind as the
 * language button. `label` is its accessible name; `badge` draws the attention dot when work is waiting. Exactly one of `onPress` (a command) or `href` (a destination).
 * At phone width only the FIRST stays in the bar; the rest are offered by `useTopBarOverflowEntries()` for the account menu.
 */
export type TopBarCustomButton = {
    readonly id: string
    readonly glyph: GlyphName
    readonly label: string
    readonly badge?: boolean
} & (
    | { readonly onPress: () => void; readonly href?: never }
    | { readonly href: string; readonly onPress?: never }
)

const PHONE_MAX_PX = 767.68
const PHONE_QUERY = `(max-width: ${PHONE_MAX_PX}px)`
const subscribePhone = (notify: () => void) => {
    if (typeof window === "undefined") return () => undefined
    const query = window.matchMedia(PHONE_QUERY)
    query.addEventListener("change", notify)
    return () => query.removeEventListener("change", notify)
}
const isPhone = () => typeof window !== "undefined" && window.matchMedia(PHONE_QUERY).matches

const TopBarOverflowContext = createContext<readonly TopBarCustomButton[]>([])

/**
 * The entries (glyph + label) of the custom buttons that left the bar at phone width (0.37.15: all but the first), for the account menu to append to its own entries. Empty above
 * 48rem and outside a `TopBar`. The app's account `DropdownMenu` spreads it: `entries={[...accountEntries, ...useTopBarOverflowEntries()]}`.
 */
export const useTopBarOverflowEntries = (): readonly DropdownMenuItem[] => {
    const buttons = useContext(TopBarOverflowContext)
    const phone = useSyncExternalStore(subscribePhone, isPhone, () => false)
    if (!phone) return []
    return buttons.slice(1).map((button): DropdownMenuItem => ({
        id: `top-bar-custom-${button.id}`,
        label: button.label,
        iconSource: glyphSource(button.glyph),
        ...(button.href === undefined ? { onAction: button.onPress } : { href: button.href }),
    }))
}

/** The trigger's name: its open or close words, then the count's words when one is drawn. */
const menuName = (menu: TopBarMenu): string => {
    const name = menu.isOpen ? menu.closeLabel : menu.openLabel
    const count = iconButtonBadgeText(menu.badge)
    return count === null ? name : `${name}, ${menu.badgeLabel ?? count}`
}

const CustomButtons = ({ buttons }: { readonly buttons: readonly TopBarCustomButton[] }) => (
    <div className="starci-core-top-bar-custom" data-grammar-top-bar-custom="true">
        {buttons.map((button) => (
            <span key={button.id} className="starci-core-top-bar-custom-item" data-grammar-top-bar-custom-item={button.id} data-grammar-attention={button.badge === true ? "true" : undefined}>
                {button.href === undefined
                    ? <IconButton variant="border" source={glyphSource(button.glyph)} label={button.label} onPress={button.onPress} />
                    : <IconButton variant="border" source={glyphSource(button.glyph)} label={button.label} href={button.href} />}
                {button.badge === true ? <span aria-hidden="true" className="starci-core-top-bar-custom-dot" data-grammar-top-bar-dot="true" /> : null}
            </span>
        ))}
    </div>
)

/**
 * The bar's second and last layer: the page tabs of an app section, under the row. A layer is a named region, so its
 * content and its label travel together; a bar with no second layer carries neither.
 */
type WithSubnavigation = { readonly subnavigation: ReactNode; readonly subnavigationLabel: string }
type WithoutSubnavigation = { readonly subnavigation?: undefined; readonly subnavigationLabel?: never }

/**
 * The fitting row, `fit` (0.47.5): the bar's navigation links and action buttons as DATA, on one line that never wraps. What does not fit the row's width moves, in order (navigation first,
 * the quiet actions next, the primary action last), into a menu opened by the three-line trigger at the row's end; the trigger exists only while the menu holds something. A site
 * header of a phone-first product passes these and nothing hand-built: the buttons stay at the one control height and a label is never broken over two lines.
 */
export type TopBarFit = {
    readonly navigationItems?: readonly TopBarNavigationItem[]
    readonly actionItems?: readonly TopBarActionItem[]
    /** The accessible name of the three-line menu trigger ("Menu"). */
    readonly overflowLabel: string
}

/**
 * The bar's search (0.48.0), by width: `wide` stands from 48rem (a `SearchField`, or a `Button` with a `Kbd` that opens the `CommandPalette`), `compact` below it (an
 * `IconButton` that opens the same palette). Give one or both; a slot left out shows nothing at its widths. Both are drawn and the stylesheet shows the one the width takes,
 * so the server and the client agree and the app writes no media class.
 */
export type TopBarSearch = {
    readonly wide?: ReactNode
    readonly compact?: ReactNode
}

export type TopBarProps = NoChildren & AriaAttributes & (WithSubnavigation | WithoutSubnavigation) & {
    readonly id?: string
    readonly role?: AriaRole
    readonly lang?: string
    readonly dir?: "ltr" | "rtl" | "auto"
    readonly "data-testid"?: string
    /** The fitting row of links and action buttons (see `TopBarFit`): what does not fit moves into the menu. */
    readonly fit?: TopBarFit
    /** App-owned identity (logo, product name) - usually a link home. */
    readonly brand: ReactNode
    /** Primary destinations shown inline at wide widths (e.g. a `<nav>` of `Link`s). */
    readonly navigation?: ReactNode
    /** Trailing actions: search, notifications, account. They stay visible at every width. */
    readonly actions?: ReactNode
    /** App-owned round icon buttons (a bell, a help) in the end cluster BEFORE `actions` (0.37.15); at phone width only the first stays, the rest go to `useTopBarOverflowEntries()`. */
    readonly customButtons?: readonly TopBarCustomButton[]
    /** The mobile menu trigger. */
    readonly menu?: TopBarMenu
    /** The search control, wide and compact (see `TopBarSearch`): before the end cluster. */
    readonly search?: TopBarSearch
    /**
     * Where the brand starts (0.48.0). `page` (default): the page inset. `sidebar`: on the column of the sidebar's item icons, so the brand mark and the icons
     * under it stand on one vertical line in a `WorkspaceShell` with a sidebar. Below 48rem, where the sidebar leaves, both start at the page inset.
     */
    readonly startInset?: "page" | "sidebar"
    /** How wide the bar's content runs (0.64.116). `full` (default): edge to edge, over a sidebar. `page`: in the centred column of a `Page`, for an app with no sidebar. */
    readonly measure?: "full" | "page"
    readonly position?: "static" | "sticky"
    /** `compact`: a 56px bar (a public page under the brand); `default`: 64px, the app's bar; `adaptive` (0.46.0): 64px from 48rem and 52px below it, the app bar of a phone-first product. */
    readonly density?: "default" | "compact" | "adaptive"
}

/**
 * Use when an app or site has one bar over every page (`fit` moves what does not fit into its menu; never wrap or hand-build the row); not when a site entry opens a panel of links: `SiteHeader`.
 *
 * The application bar (`<header>`, the banner landmark at page level): brand, inline navigation,
 * actions and a menu trigger that replaces the inline navigation below 48rem, and at most one more layer (`subnavigation`). The trigger reports
 * `aria-expanded`; the drawer it opens stays app/overlay-owned.
 *
 * Landmark rule: a page has ONE banner, and the app bar owns it. Hosted in `WorkspaceShell`'s
 * `header` slot, the shell yields (its wrapper becomes a plain `div`) so the banner is never nested.
 */
export const TopBar = ({ brand, navigation, actions, customButtons, menu, search, startInset = "page", measure = "full", subnavigation, subnavigationLabel, fit, position = "sticky", density = "default", ...headerProps }: TopBarProps) => (
    <>
    <TopBarOverflowContext.Provider value={customButtons ?? []}>
    <SurfaceNesting>
    <header
        {...headerProps}
        className={"starci-core-top-bar"}
        data-component="TopBar"
        data-tier="composite"
        data-grammar-top-bar-position={position}
        data-grammar-top-bar-density={density}
        data-grammar-top-bar-start={startInset}
        data-grammar-top-bar-measure={measure}
        data-grammar-top-bar-menu={menu === undefined ? "none" : menu.visibility ?? "compact"}
        data-grammar-top-bar-subnavigation={subnavigation === undefined ? "false" : "true"}
    >
        <div className="starci-core-top-bar-main" data-grammar-top-bar-main="true">
        {menu === undefined ? null : (
            <HeroButton
                aria-expanded={menu.isOpen}
                aria-label={menuName(menu)}
                className="starci-core-top-bar-menu-trigger"
                data-grammar-top-bar-trigger="true"
                isIconOnly
                onPress={() => menu.onOpenChange(!menu.isOpen)}
                type="button"
                variant="ghost"
                {...(menu.controls === undefined ? {} : { "aria-controls": menu.controls })}
            >
                {menu.icon}
                {iconButtonBadgeText(menu.badge) === null ? null : <OverlayCountContext.Provider value="overlay"><span aria-hidden="true" className="starci-core-icon-button-badge"><Badge kind="count" tone={menu.badgeTone ?? "neutral"}>{iconButtonBadgeText(menu.badge) ?? ""}</Badge></span></OverlayCountContext.Provider>}
            </HeroButton>
        )}
        <div className="starci-core-top-bar-brand" data-grammar-top-bar-brand="true">
            <Stand bar="brand"><BadgeHostContext.Provider value="top-bar-brand">{typeof brand === "string" ? <span className="starci-core-top-bar-brand-name">{brand}</span> : brand}</BadgeHostContext.Provider></Stand>
        </div>
        {navigation === undefined ? null : <div className="starci-core-top-bar-navigation" data-grammar-top-bar-navigation="true">{navigation}</div>}
        {fit === undefined ? null : <TopBarFitRow navigationItems={fit.navigationItems ?? []} actionItems={fit.actionItems ?? []} overflowLabel={fit.overflowLabel} />}
        {search === undefined ? null : (
            <div className="starci-core-top-bar-search" data-grammar-top-bar-search="true">
                {search.wide === undefined ? null : <span className="starci-core-top-bar-search-wide" data-grammar-top-bar-search-slot="wide">{search.wide}</span>}
                {search.compact === undefined ? null : <span className="starci-core-top-bar-search-compact" data-grammar-top-bar-search-slot="compact">{search.compact}</span>}
            </div>
        )}
        {actions === undefined && (customButtons === undefined || customButtons.length === 0) ? null : (
            <div className="starci-core-top-bar-actions" data-grammar-top-bar-actions="true">
                <GroundScope value={{ kind: "band" }}>
                    {customButtons === undefined || customButtons.length === 0 ? null : <CustomButtons buttons={customButtons} />}
                    <Stand bar="actions">{actions}</Stand>
                </GroundScope>
            </div>
        )}
        </div>
        {subnavigation === undefined ? null : (
            <div
                aria-label={subnavigationLabel}
                className="starci-core-top-bar-subnavigation"
                data-grammar-top-bar-subnavigation-row="true"
                role="region"
            >
                {subnavigation}
            </div>
        )}
    </header>
    </SurfaceNesting>
    </TopBarOverflowContext.Provider>
    </>
)
