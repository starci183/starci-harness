import type { IconSource } from "./index.js"
import {
    HeroArrowRight,
    HeroArrowTopRightOnSquare,
    HeroArrowUp,
    HeroArrowUpTray,
    HeroBars3,
    HeroBell,
    HeroCheckCircle,
    HeroChevronDown,
    HeroChevronLeft,
    HeroChevronRight,
    HeroEllipsisHorizontal,
    HeroExclamationCircle,
    HeroExclamationTriangle,
    HeroInbox,
    HeroInformationCircle,
    HeroMagnifyingGlass,
    HeroMinus,
    HeroPaperAirplane,
    HeroPaperClip,
    HeroPencil,
    HeroPlus,
    HeroPushPin,
    HeroSplitPaneEnd,
    HeroStop,
    HeroXMark,
} from "./heroicons.js"

/**
 * The closed glyph vocabulary Grammar draws itself, for the few marks every product needs and an app with no icon registry cannot
 * supply: `empty` (an empty tray: nothing here yet), `arrow-end` (go on: the mark that follows a label that leads somewhere), `chevron-end` (a pressable row opens something: the quiet mark at its end), `more` (an overflow menu), `send`, `panel-end` (show or hide the pane at the end of a layout), `pencil` (edit), `close`, `search` (the magnifier, for a search that opens on press) `bell` (something is waiting) `menu` (the three lines that open a navigation menu), `attach` (a paperclip: add a file to what is being written) `pin` (a pushpin: keep an item at the top) `stop` (a rounded square: stop what is running, the send action of a chat composer while an answer streams) and `arrow-up` (back to the top of the page, `BackToTop`).
 * Every one is a glyph of the one icon set (`heroicons.tsx`); any other glyph stays app-owned (`Icon` with a `source`, from `@heroicons/react/24/outline`, or `@starci/heroicons` for what it lacks).
 */
export const GLYPH_NAMES = ["more", "send", "panel-end", "pencil", "close", "search", "arrow-end", "chevron-end", "empty", "plus", "upload", "external", "chevron-down", "chevron-start", "minus", "info", "success", "warning", "danger", "bell", "menu", "attach", "pin", "stop", "arrow-up"] as const

export type GlyphName = (typeof GLYPH_NAMES)[number]

/** A box with an arrow out of its corner: the link leaves the app (Link `kind="external"` draws it after the label). */
export const ExternalGlyph: IconSource = HeroArrowTopRightOnSquare

const SOURCES: Readonly<Record<GlyphName, IconSource>> = {
    more: HeroEllipsisHorizontal,
    send: HeroPaperAirplane,
    "panel-end": HeroSplitPaneEnd,
    pencil: HeroPencil,
    close: HeroXMark,
    search: HeroMagnifyingGlass,
    "arrow-end": HeroArrowRight,
    "chevron-end": HeroChevronRight,
    empty: HeroInbox,
    plus: HeroPlus,
    upload: HeroArrowUpTray,
    external: HeroArrowTopRightOnSquare,
    "chevron-down": HeroChevronDown,
    "chevron-start": HeroChevronLeft,
    minus: HeroMinus,
    info: HeroInformationCircle,
    success: HeroCheckCircle,
    warning: HeroExclamationTriangle,
    danger: HeroExclamationCircle,
    bell: HeroBell,
    menu: HeroBars3,
    attach: HeroPaperClip,
    pin: HeroPushPin,
    stop: HeroStop,
    "arrow-up": HeroArrowUp,
}

/** The SVG source of a glyph of the vocabulary, for `Icon`. */
export const glyphSource = (name: GlyphName): IconSource => SOURCES[name]
