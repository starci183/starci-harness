"use client"

import { Button as AriaButton } from "react-aria-components"
import { useEffect, useId, useRef, useState, type ReactNode } from "react"
import { typeRoleClassName } from "../../../common/typeRoles.js"
import { Section } from "../Section/index.js"
import { Stack } from "../Stack/index.js"
import { Drawer } from "../Drawer/index.js"
import { GroundScope } from "../../groundContext.js"
import { Button } from "../../leaf/Button/index.js"
import { IconButton } from "../../leaf/IconButton/index.js"
import { Icon, type IconSource } from "../../leaf/Icon/index.js"
import { glyphSource } from "../../leaf/Icon/glyphs.js"
import { Link } from "../../leaf/Link/index.js"
import type { NoChildren } from "../../tier.js"

/*
 * FRAME - `SiteHeader` (0.64.65, h-grammar-mobile-2): the header of a public marketing site. The TopBar is the console's bar (a workspace, a
 * switcher, a bell); a site's header is another object: a logo, a few top entries of which some open a MEGA MENU (a panel of columns of
 * destinations under the header, across the window), the site's tools (a language globe), a quiet secondary action ("Đăng nhập") and the one
 * primary ("Bắt đầu"). Below its wide breakpoint it becomes the phone header: the logo, the tools, the primary under its short label and a
 * menu button that opens a two-level sheet (the entries, then one menu's destinations). It was the NIVO landing's own region before (an app
 * header with hand-built mega menus whose language globe still wore a ring, because the Grammar ghost look only reached inside a TopBar).
 *
 * Everything that is a control is the one control size, 40 (DNA-COMMON-ONE-CONTROL-SIZE). The header's icon tools are GHOST icon buttons
 * (the bar rule of 0.64.64 extends to `.starci-core-site-header-tools`): an app passes its `IconButton variant="border"` and the header
 * paints no ring. An entry that opens a menu ends in the caret, which points down and turns up while its menu is open.
 */

/** One destination of a mega menu column: a glyph or a small picture, its title and one line, the whole entry one link. */
export type SiteHeaderMenuItem = {
    readonly id: string
    readonly title: string
    /** One line under the title: what the reader finds there. */
    readonly description?: string
    readonly href: string
    /** A glyph before the title (the app's own icon source). Give `icon` or `media`, not both. */
    readonly icon?: IconSource
    /** A small picture before the title (the app's `Image`, a 4:3 thumbnail), for a column of examples; drawn at the thumbnail size. */
    readonly media?: ReactNode
}

/** A column of a mega menu: its heading and its destinations. `isWide` spans two tracks and lays its entries in two columns. */
export type SiteHeaderMenuColumn = {
    readonly id: string
    readonly heading: string
    readonly isWide?: boolean
    readonly items: ReadonlyArray<SiteHeaderMenuItem>
}

/**
 * The featured card at a mega menu's end: a heading over the card, a picture, an optional status (the app's `Badge`), a title, a line and
 * ONE action. `look: "link"` (default) is a head link (the sliding arrow); `look: "primary"` a primary Button, for a menu whose feature is a
 * command ("Đăng ký"). The menu's other links are destinations, so a primary here is the panel's one primary.
 */
export type SiteHeaderMenuFeature = {
    readonly heading: string
    readonly media?: ReactNode
    readonly status?: ReactNode
    readonly title: string
    readonly description?: string
    readonly action: { readonly label: string; readonly href: string; readonly look?: "link" | "primary" }
}

/** What one mega menu holds: an intro line, its columns, an optional featured card, and the foot (the section's overview link and a hint). */
export type SiteHeaderMenu = {
    readonly intro?: string
    readonly columns: ReadonlyArray<SiteHeaderMenuColumn>
    readonly feature?: SiteHeaderMenuFeature
    /** The link to the whole section ("Xem tất cả giải pháp"), at the panel's foot and at the end of the phone sheet's second level. */
    readonly overview?: { readonly label: string; readonly href: string }
    /** A muted line at the panel's foot beside the overview link (a keyboard hint, a note). Wide panel only. */
    readonly hint?: string
}

/** A top entry that is a page of its own: a plain link, current while the reader is in it. */
export type SiteHeaderLinkEntry = {
    readonly id: string
    readonly label: string
    readonly href: string
    readonly isCurrent?: boolean
    readonly menu?: never
}

/** A top entry that opens a mega menu (wide) or the sheet's second level (phone). */
export type SiteHeaderMenuEntry = {
    readonly id: string
    readonly label: string
    readonly menu: SiteHeaderMenu
    readonly isCurrent?: boolean
    readonly href?: never
}

export type SiteHeaderEntry = SiteHeaderLinkEntry | SiteHeaderMenuEntry

/** An action of the header: a destination (a site's sign-in and sign-up are pages). */
export type SiteHeaderAction = { readonly label: string; readonly href: string }

/**
 * Where the header switches from the phone layout to the full one (the entries inline, the mega menus, the secondary action): `md` 48rem
 * (768), `lg` 64rem (1024, the default), `xl` 80rem (1280). A site whose entries and actions need more room (NIVO's five entries and two
 * actions ran past a 1024 window) takes a later step. Named steps, not pixels: the switch is a media query, decided in CSS, so the server and
 * the client draw the same header and an app writes no media class.
 */
export type SiteHeaderBreakpoint = "md" | "lg" | "xl"

export type SiteHeaderProps = NoChildren & {
    /** The header landmark's name ("Đầu trang"). */
    readonly label: string
    /** The entries' navigation landmark name ("Điều hướng chính"); the phone sheet's list takes it too. */
    readonly navigationLabel: string
    /** The site's identity, usually its logo linking home. App-owned. */
    readonly brand: ReactNode
    /** The top entries, in order: links and menus. */
    readonly entries: ReadonlyArray<SiteHeaderEntry>
    /**
     * The site's icon tools before the actions (a language globe menu): `IconButton`s or menus triggered by one. They stay at every width and
     * are drawn as ghosts (no ring, no ground at rest) whatever look they were given.
     */
    readonly tools?: ReactNode
    /** The quiet action ("Đăng nhập"): a border Button in the full layout; on a phone it moves to the foot of the sheet. */
    readonly secondary?: SiteHeaderAction
    /**
     * The one primary ("Bắt đầu với NIVO"): a primary Button at every width. `shortLabel` is its label on a phone ("Bắt đầu"); the sheet's foot
     * repeats the full label as a full-width primary.
     */
    readonly primary?: SiteHeaderAction & { readonly shortLabel?: string }
    /** The phone sheet's words: its trigger's name while closed and open, its title, and the back action of its second level. */
    readonly phoneMenu: { readonly openLabel: string; readonly closeLabel: string; readonly title: string; readonly backLabel: string }
    /** Where the full layout starts (see `SiteHeaderBreakpoint`). Default `lg`. */
    readonly wideFrom?: SiteHeaderBreakpoint
    /** `sticky` (default) stays at the top of the window over a blurred ground; `static` scrolls away with the page. */
    readonly position?: "sticky" | "static"
    /** The bar shrinks from 64 to 56 once the reader has scrolled past its own height (a sticky site header). Default `true`. */
    readonly shrinksOnScroll?: boolean
}

/** The hover delays of a mega menu: it opens 120ms after the pointer rests on an entry and closes 200ms after the pointer leaves. */
const OPEN_DELAY_MS = 120
const CLOSE_DELAY_MS = 200
/** How far the reader scrolls before a shrinking header shrinks. */
const SHRINK_AFTER_PX = 24

/**
 * Which mega menu is open, with the hover delays. A menu the pointer opened closes when the pointer leaves the header and the panel; a press
 * PINS it (a press on the entry the hover just opened keeps it open), and a pinned menu closes by a second press on its entry, Escape, a press
 * outside the header or a destination taken. Escape gives focus back to the entry that opened the menu.
 */
const useMegaMenu = () => {
    const [openId, setOpenId] = useState<string | null>(null)
    const [pinnedId, setPinnedId] = useState<string | null>(null)
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
    const clearTimer = () => {
        if (timer.current !== null) clearTimeout(timer.current)
        timer.current = null
    }
    const close = () => {
        clearTimer()
        setOpenId(null)
        setPinnedId(null)
    }
    /** Opens (`id`) or closes (`null`) after `delay`; a pinned menu is never closed by the pointer leaving. */
    const later = (id: string | null, delay: number) => {
        clearTimer()
        if (id === null && pinnedId !== null) return
        timer.current = setTimeout(() => {
            setOpenId(id)
            if (id !== null && id !== pinnedId) setPinnedId(null)
        }, delay)
    }
    const press = (id: string) => {
        clearTimer()
        if (openId === id && pinnedId === id) {
            close()
            return
        }
        setOpenId(id)
        setPinnedId(id)
    }
    useEffect(() => clearTimer, [])
    return { openId, close, later, press, clearTimer }
}

/** Whether the page has scrolled past the header's own height (read on scroll, passive), for the shrinking bar. */
const useScrolledPast = (enabled: boolean): boolean => {
    const [isScrolled, setScrolled] = useState(false)
    useEffect(() => {
        if (!enabled) return undefined
        const read = () => setScrolled(window.scrollY > SHRINK_AFTER_PX)
        read()
        window.addEventListener("scroll", read, { passive: true })
        return () => window.removeEventListener("scroll", read)
    }, [enabled])
    return isScrolled
}

/** One destination of a column: the glyph or picture, the title and its line, the whole entry a link. */
const MenuItem = ({ item, onFollow }: { readonly item: SiteHeaderMenuItem; readonly onFollow: () => void }) => (
    <li className="starci-core-site-header-menu-item">
        <a className="starci-core-site-header-menu-link" href={item.href} onClick={onFollow}>
            {item.media === undefined ? null : <span className="starci-core-site-header-menu-media" aria-hidden="true">{item.media}</span>}
            {item.icon === undefined || item.media !== undefined ? null : <span className="starci-core-site-header-menu-glyph" aria-hidden="true"><Icon source={item.icon} usage="control" /></span>}
            <span className="starci-core-site-header-menu-copy">
                <span className={`starci-core-site-header-menu-title ${typeRoleClassName("label.item")}`}>{item.title}</span>
                {item.description === undefined ? null : <span className={`starci-core-site-header-menu-description ${typeRoleClassName("caption")}`}>{item.description}</span>}
            </span>
        </a>
    </li>
)

/** The featured card at a panel's end. */
const MenuFeature = ({ feature }: { readonly feature: SiteHeaderMenuFeature }) => (
    <div className="starci-core-site-header-menu-column" data-grammar-site-header-column="feature">
        <p className={`starci-core-site-header-menu-heading ${typeRoleClassName("label.group")}`}>{feature.heading}</p>
        <div className="starci-core-site-header-feature">
            {feature.media === undefined ? null : <div className="starci-core-site-header-feature-media">{feature.media}</div>}
            <div className="starci-core-site-header-feature-body">
                {feature.status ?? null}
                <span className={typeRoleClassName("label.item")}>{feature.title}</span>
                {feature.description === undefined ? null : <span className={`starci-core-site-header-feature-description ${typeRoleClassName("body")}`}>{feature.description}</span>}
                {feature.action.look === "primary"
                    ? <Button variant="primary" href={feature.action.href}>{feature.action.label}</Button>
                    : <Link href={feature.action.href} variant="head">{feature.action.label}</Link>}
            </div>
        </div>
    </div>
)

/** The mega menu panel of one entry, under the header across the window: the intro, the columns, the feature, the foot. */
const MenuPanel = ({ id, entry, onEnter, onLeave, onFollow }: {
    readonly id: string
    readonly entry: SiteHeaderMenuEntry
    readonly onEnter: () => void
    readonly onLeave: () => void
    readonly onFollow: () => void
}) => (
    <div
        id={id}
        role="region"
        aria-label={entry.label}
        className="starci-core-site-header-panel"
        data-grammar-site-header-panel="true"
        onPointerEnter={onEnter}
        onPointerLeave={onLeave}
    >
        <div className="starci-core-site-header-panel-inner">
            {entry.menu.intro === undefined ? null : <p className={`starci-core-site-header-panel-intro ${typeRoleClassName("body")}`}>{entry.menu.intro}</p>}
            <div className="starci-core-site-header-panel-columns">
                {entry.menu.columns.map((column) => (
                    <div key={column.id} className="starci-core-site-header-menu-column" data-grammar-site-header-column={column.isWide === true ? "wide" : "narrow"}>
                        <p className={`starci-core-site-header-menu-heading ${typeRoleClassName("label.group")}`}>{column.heading}</p>
                        <ul className="starci-core-site-header-menu-list">
                            {column.items.map((item) => <MenuItem key={item.id} item={item} onFollow={onFollow} />)}
                        </ul>
                    </div>
                ))}
                {entry.menu.feature === undefined ? null : <MenuFeature feature={entry.menu.feature} />}
            </div>
            {entry.menu.overview === undefined && entry.menu.hint === undefined ? null : (
                <div className="starci-core-site-header-panel-foot">
                    {entry.menu.overview === undefined ? null : <Link href={entry.menu.overview.href} variant="head" onFollow={onFollow}>{entry.menu.overview.label}</Link>}
                    {entry.menu.hint === undefined ? null : <span className={`starci-core-site-header-panel-hint ${typeRoleClassName("caption")}`}>{entry.menu.hint}</span>}
                </div>
            )}
        </div>
    </div>
)

/** The phone sheet's second level: back, each column as a list, the feature's action, the overview. */
const PhoneLevel = ({ entry, backLabel, onBack }: { readonly entry: SiteHeaderMenuEntry; readonly backLabel: string; readonly onBack: () => void }) => (
    <Stack gap="section">
        <Button variant="border" onPress={onBack}>{backLabel}</Button>
        {entry.menu.columns.map((column) => (
            <Section
                key={column.id}
                kind="list"
                title={column.heading}
                empty={column.heading}
                items={column.items.map((item) => ({
                    id: item.id,
                    title: item.title,
                    href: item.href,
                    ...(item.description === undefined ? {} : { description: item.description }),
                    ...(item.icon === undefined ? {} : { leading: { icon: item.icon } }),
                }))}
            />
        ))}
        {entry.menu.feature === undefined ? null : (
            <Button variant={entry.menu.feature.action.look === "primary" ? "primary" : "border"} width="fill" href={entry.menu.feature.action.href} {...(entry.menu.feature.action.look === "primary" ? {} : { endArrow: true })}>
                {entry.menu.feature.action.label}
            </Button>
        )}
        {entry.menu.overview === undefined ? null : <Button variant="border" width="fill" href={entry.menu.overview.href} endArrow>{entry.menu.overview.label}</Button>}
    </Stack>
)

/**
 * The phone sheet (a side `Drawer`): the entries as a list (a menu entry opens its second level in place, a page entry goes there), then the
 * primary and the secondary as full-width buttons. At most two levels; the back action returns to the first. Closing the sheet resets it.
 */
const PhoneMenu = ({ entries, primary, secondary, words, navigationLabel }: {
    readonly entries: ReadonlyArray<SiteHeaderEntry>
    readonly primary: SiteHeaderProps["primary"]
    readonly secondary: SiteHeaderProps["secondary"]
    readonly words: SiteHeaderProps["phoneMenu"]
    readonly navigationLabel: string
}) => {
    const [isOpen, setOpen] = useState(false)
    const [levelId, setLevelId] = useState<string | null>(null)
    const level = entries.find((entry): entry is SiteHeaderMenuEntry => entry.id === levelId && entry.menu !== undefined)
    return (
        <Drawer
            title={words.title}
            closeLabel={words.closeLabel}
            placement="right"
            isOpen={isOpen}
            onOpenChange={(open) => {
                setOpen(open)
                if (!open) setLevelId(null)
            }}
            trigger={<IconButton glyph="menu" label={isOpen ? words.closeLabel : words.openLabel} aria-expanded={isOpen} />}
        >
            {level === undefined ? (
                <Stack gap="section">
                    <Section
                        kind="list"
                        ariaLabel={navigationLabel}
                        empty={navigationLabel}
                        items={entries.map((entry) => entry.menu === undefined
                            ? { id: entry.id, title: entry.label, href: entry.href }
                            : { id: entry.id, title: entry.label, onPress: () => setLevelId(entry.id) })}
                    />
                    {primary === undefined && secondary === undefined ? null : (
                        <Stack gap="row">
                            {primary === undefined ? null : <Button variant="primary" width="fill" href={primary.href}>{primary.label}</Button>}
                            {secondary === undefined ? null : <Button variant="border" width="fill" href={secondary.href}>{secondary.label}</Button>}
                        </Stack>
                    )}
                </Stack>
            ) : <PhoneLevel entry={level} backLabel={words.backLabel} onBack={() => setLevelId(null)} />}
        </Drawer>
    )
}

/**
 * The header of a public marketing site, with mega menus and a phone sheet (see the block comment above).
 *
 * Wide (from `wideFrom`): brand, the entries (links, and menu entries that open their panel on hover after 120ms or on a press, which pins
 * it), then the tools, the secondary and the primary at the row's end. An open panel spans the window under the header and dims the page under
 * it; Escape, a press outside, a second press on the entry or a followed destination closes it. Phone: brand, tools, the primary under its
 * short label, and the menu button that opens the sheet. Sticky by default over a blurred ground, 64 tall and 56 once scrolled.
 * Contract: header landmark named by `label`, entries a `<nav>` named by `navigationLabel`; a menu entry is a button with `aria-expanded` and
 * `aria-controls` (A11Y-2 STATE-7); every control 40 (DNA-COMMON-ONE-CONTROL-SIZE); the caret turns, still under reduced motion (MOTION-2).
 */
export const SiteHeader = ({
    label,
    navigationLabel,
    brand,
    entries,
    tools,
    secondary,
    primary,
    phoneMenu,
    wideFrom = "lg",
    position = "sticky",
    shrinksOnScroll = true,
}: SiteHeaderProps) => {
    const baseId = useId()
    const mega = useMegaMenu()
    const isScrolled = useScrolledPast(shrinksOnScroll)
    const headerRef = useRef<HTMLElement>(null)
    const entryRefs = useRef(new Map<string, HTMLElement>())
    const open = entries.find((entry): entry is SiteHeaderMenuEntry => entry.id === mega.openId && entry.menu !== undefined)
    const panelId = (id: string) => `${baseId}-menu-${id}`

    // While a menu is open: Escape closes it and gives focus back to its entry; a press outside the header closes it.
    useEffect(() => {
        if (open === undefined) return undefined
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return
            const opener = entryRefs.current.get(open.id)
            mega.close()
            opener?.focus()
        }
        const onPointer = (event: PointerEvent) => {
            const header = headerRef.current
            const panel = document.getElementById(panelId(open.id))
            const target = event.target as Node | null
            if (target === null) return
            const inRow = header?.querySelector(".starci-core-site-header-row")?.contains(target) === true
            if (!inRow && panel?.contains(target) !== true) mega.close()
        }
        window.addEventListener("keydown", onKey)
        document.addEventListener("pointerdown", onPointer)
        return () => {
            window.removeEventListener("keydown", onKey)
            document.removeEventListener("pointerdown", onPointer)
        }
    })

    return (
        <header
            ref={headerRef}
            aria-label={label}
            className="starci-core-site-header"
            data-component="SiteHeader"
            data-tier="frame"
            data-contract="A11Y-2 STATE-7"
            data-grammar-site-header-wide-from={wideFrom}
            data-grammar-site-header-position={position}
            data-grammar-site-header-scrolled={isScrolled ? "true" : "false"}
            data-grammar-site-header-open={open === undefined ? "false" : "true"}
            onPointerLeave={() => mega.later(null, CLOSE_DELAY_MS)}
        >
            <div className="starci-core-site-header-row">
                <div className="starci-core-site-header-brand">{brand}</div>
                <nav aria-label={navigationLabel} className="starci-core-site-header-nav" data-grammar-site-header-wide="true">
                    {entries.map((entry) => entry.menu === undefined ? (
                        <span key={entry.id} className="starci-core-site-header-entry" data-grammar-site-header-entry="link" data-grammar-current={entry.isCurrent === true ? "true" : "false"}>
                            <Link href={entry.href} variant="plain" isCurrent={entry.isCurrent === true}>{entry.label}</Link>
                        </span>
                    ) : (
                        <AriaButton
                            key={entry.id}
                            ref={(node: HTMLButtonElement | null) => {
                                if (node === null) entryRefs.current.delete(entry.id)
                                else entryRefs.current.set(entry.id, node)
                            }}
                            type="button"
                            className="starci-core-site-header-entry"
                            data-grammar-site-header-entry="menu"
                            data-grammar-current={entry.isCurrent === true ? "true" : "false"}
                            data-grammar-site-header-entry-open={mega.openId === entry.id ? "true" : "false"}
                            aria-expanded={mega.openId === entry.id}
                            aria-controls={panelId(entry.id)}
                            onPress={() => mega.press(entry.id)}
                            onHoverStart={() => mega.later(entry.id, OPEN_DELAY_MS)}
                        >
                            <span className={typeRoleClassName("label.item")}>{entry.label}</span>
                            <span className="starci-core-site-header-caret" aria-hidden="true"><Icon source={glyphSource("chevron-down")} usage="control" /></span>
                        </AriaButton>
                    ))}
                </nav>
                <div className="starci-core-site-header-end">
                    {tools === undefined ? null : <div className="starci-core-site-header-tools"><GroundScope value={{ kind: "band" }}>{tools}</GroundScope></div>}
                    {secondary === undefined ? null : (
                        <span className="starci-core-site-header-wide-only" data-grammar-site-header-wide="true">
                            <Button variant="border" href={secondary.href}>{secondary.label}</Button>
                        </span>
                    )}
                    {primary === undefined ? null : (
                        <>
                            <span className="starci-core-site-header-wide-only" data-grammar-site-header-wide="true">
                                <Button variant="primary" href={primary.href}>{primary.label}</Button>
                            </span>
                            <span className="starci-core-site-header-phone-only" data-grammar-site-header-phone="true">
                                <Button variant="primary" href={primary.href}>{primary.shortLabel ?? primary.label}</Button>
                            </span>
                        </>
                    )}
                    <span className="starci-core-site-header-phone-only starci-core-site-header-tools" data-grammar-site-header-phone="true">
                        <GroundScope value={{ kind: "band" }}>
                            <PhoneMenu entries={entries} primary={primary} secondary={secondary} words={phoneMenu} navigationLabel={navigationLabel} />
                        </GroundScope>
                    </span>
                </div>
            </div>
            {open === undefined ? null : (
                <>
                    <MenuPanel id={panelId(open.id)} entry={open} onEnter={mega.clearTimer} onLeave={() => mega.later(null, CLOSE_DELAY_MS)} onFollow={mega.close} />
                    <div aria-hidden="true" className="starci-core-site-header-dim" data-grammar-site-header-dim="true" />
                </>
            )}
        </header>
    )
}
