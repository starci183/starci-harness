import type { LogoSource } from "./logos/logo.js"
import type { ReactNode } from "react"
import type { ItemDescriptionLines } from "./collectionItem.js"
import type { PresentationState } from "./state.js"
import type { MarkState } from "./statusMark.js"
import type { DropdownMenuEntry } from "./branch/DropdownMenu/index.js"
import type { AvatarChannel, AvatarKind, AvatarMark, AvatarShape } from "./leaf/Avatar/index.js"
import type { ToneSlot } from "./toneSlot.js"
import type { BadgeTone } from "./leaf/Badge/index.js"
import type { IconSource } from "./leaf/Icon/index.js"
import type { InlineStatusState } from "./leaf/InlineStatus/index.js"
import type { IconTileTone, TileActivity, TileImage } from "./leaf/IconTile/index.js"
import type { SurfaceHeadingLevel } from "./leaf/Label/index.js"
import type { LinkProps } from "./leaf/Link/index.js"
import type { ButtonProps, ButtonVariant } from "./leaf/Button/index.js"
import type { ImageFacts, ImageProps, MediaSourceRef } from "./leaf/Image/index.js"

/** A status mark as data: the words, the tone, and whether it leads with a status dot. */
export type BadgeData = {
    /** The run state the chip says: it draws the state's glyph before the words and picks the tone (`Badge state`). */
    readonly state?: InlineStatusState
    readonly label: string
    readonly tone?: BadgeTone
    /** A status with its words: draws the leading dot. */
    readonly isDot?: boolean
}

/** A person or an agent as data. */
export type AvatarData = {
    readonly name: string
    readonly seed?: string
    readonly src?: string
    /** With `kind: "logo"`: the logo on the white tile (`Avatar hasPlate`). */
    readonly hasPlate?: boolean
    readonly kind?: AvatarKind
    readonly shape?: AvatarShape
    /** The app's own soft pair for the initials (`ToneSlot`, 0.55.1), as on an `Avatar`. */
    readonly tone?: ToneSlot
    /** A brand mark instead of the initials, as on an `Avatar`: a provider whose picture is not there yet shows its logo. An `src` that loads covers it. */
    readonly mark?: AvatarMark
    /** The channel the person writes on, as on an `Avatar`, with the name it is read by. */
    readonly channel?: AvatarChannel
    readonly channelLabel?: string
}

/** A picture as data. `alt` is required; pass "" only for a purely decorative one. */
export type ImageData = MediaSourceRef & {
    readonly alt: string
}

/** One visible command of an item or a tile: a destination or a same-document command, never both. */
export type ItemAction = Pick<ButtonProps, "isPending"> & {
    readonly label: string
    /**
     * The command's look (0.55.0, the Button's three): `border` (default) the outlined pill of an item command; `danger` a destructive one (sign out,
     * remove; a confirming press belongs in a dialog); `primary` the region's ONE solid action (`DNA-COMMON-ONE-ACCENT-FILL` counts it with every other filled button).
     */
    readonly variant?: ButtonVariant
    readonly isDisabled?: boolean
    /** The command leads somewhere (opens a page, the next step): the button ends with Grammar's arrow (`Button endArrow`). */
    readonly endArrow?: boolean
} & (
    | { readonly href: string; readonly press?: never }
    | { readonly press: () => void; readonly href?: never }
)

/** The commands of an item beyond its one visible action. */
export type ItemMenu = {
    /** The accessible name of the menu button. */
    readonly label: string
    readonly entries: readonly DropdownMenuEntry[]
}

/** The mark that leads a row. */
export type ItemLeading =
    /** A maker's own logo from the Grammar's registry (`BrandMark`), on the neutral 40 tile. */
    | { readonly logo: LogoSource; readonly size?: never; readonly avatar?: never; readonly icon?: never; readonly position?: never; readonly state?: never; readonly activity?: never; readonly step?: never; readonly image?: never }
    | { readonly avatar: AvatarData; readonly size?: "xs" | "sm" | "md"; readonly icon?: never; readonly position?: never; readonly step?: never; readonly image?: never }
    | {
        readonly icon: IconSource
        /** The tile's soft pair (`IconTile tone`): a built-in or declared tone, or the app's own pair (`ToneSlot`), so an agent in a row wears its own colour. Neutral when omitted. */
        readonly tone?: IconTileTone | ToneSlot
        readonly size?: "sm" | "md"; readonly avatar?: never; readonly position?: never; readonly state?: never; readonly activity?: never; readonly step?: never; readonly image?: never
    }
    /**
     * A row among DIFFERENT things side by side (0.55.0, the status-mark rule, case 2 "which thing is which?": a run or workflow list, notification
     * rows): the subject icon on the round 40px plate of the state's tone. The status then trails as an `InlineStatus` (the row's `value`), never a second circle.
     */
    | { readonly icon: IconSource; readonly state: MarkState; readonly size?: never; readonly avatar?: never; readonly position?: never; readonly activity?: never; readonly step?: never; readonly image?: never }
    /**
     * A row of a subject the app runs (0.64.1, a workflow, a run of it): the subject's own icon on its ROUND tile of what it is doing (`IconTile activity`,
     * its soft pair, `TILE_ACTIVITY_LOOK`; a running tile is still), the same tile its page head wears. The status still trails as an `InlineStatus`.
     */
    | { readonly icon: IconSource; readonly activity: TileActivity; readonly size?: never; readonly avatar?: never; readonly position?: never; readonly state?: never; readonly step?: never; readonly image?: never }
    /**
     * A row of a subject that has its own picture (a workflow's uploaded image): the picture round inside the 40 tile, the plate of its
     * `activity` (C) or `state` (B) showing round it as its ring (`IconTile image`), so the row keeps the state's colour. Still; the status trails as an `InlineStatus`.
     */
    | { readonly image: TileImage; readonly activity?: TileActivity; readonly state?: MarkState; readonly size?: never; readonly avatar?: never; readonly icon?: never; readonly position?: never; readonly step?: never }
    | { readonly position: number; readonly format?: "ordinal" | "hash"; readonly size?: never; readonly avatar?: never; readonly icon?: never; readonly step?: never; readonly image?: never }
    /**
     * A row whose place in an order is its number (0.64.11):
     * the number on the round 20 item tile (`IconTile step size="item"`, neutral, or `accent` for the reader's current one), even when the row is pressed.
     * The leading column keeps the 40 tile's width, so the titles of a list that mixes numbered rows with icon rows (a locked lesson's lock) stand in one column.
     */
    | { readonly step: number; readonly tone?: "neutral" | "accent"; readonly size?: never; readonly avatar?: never; readonly icon?: never; readonly position?: never; readonly image?: never }

type ListRowDestination = Pick<LinkProps, "href" | "onFollow"> | {
    readonly href?: never
    readonly onFollow?: never
}

/**
 * A row that can be moved by dragging, with a keyboard alternative (Alt + arrow keys). A `Board` supplies it to its rows; an app
 * rarely writes it. The drag is react-aria's `useDrag`: a mouse, a touch screen's long press, Enter on the focused row and a screen
 * reader's activation all start it, and `onDragStart` and `onDragEnd` run for each. The row keeps its look at rest: the grip (six dots
 * at the start edge) shows on hover and on focus, and always on a touch screen, where there is no hover.
 */
export type RowDrag = {
    readonly onDragStart: () => void
    readonly onDragEnd: () => void
    /** Alt + ArrowLeft or ArrowRight on the focused row: move it to the previous or next place. */
    readonly onMoveKey?: (direction: "previous" | "next") => void
    /** The words that explain the keyboard move to a screen reader (the app's language). */
    readonly keyHint?: string
    /** This row is the one being dragged: it stays where it started as the origin slot (a dashed, emptied place), while the card itself is in flight. */
    readonly isOrigin?: boolean
}

/**
 * The tone of a row's leading edge (0.45.1): a 2px bar on the row's start edge in the theme's token of that tone (`accent`, `success`, `warning`, `danger`), the same bar a selected
 * table row draws. It marks a row that waits for the reader or leads a list (a pending approval, the most recent item), never a status word: the row's badge or meta carries the words.
 */
export type RowEdgeTone = "accent" | "info" | "success" | "warning" | "danger"

/** The tone of a table row's ground (0.46.2): the row takes the soft pair of the theme's token of that tone. The same four tones as the edge; see `DataTableRow.groundTone`. */
export type RowGroundTone = RowEdgeTone

/** One row of a list. A destination links its text title; its sibling commands remain separate targets. */
export type ListRowData = {
    readonly id: string
    readonly title: string
    /**
     * The title drawn with inline marks (0.55.1): the same words as `title` with a term that carries its note (`GlossaryTerm`, `SidenoteTerm`) or
     * inline `Code` among them. `title` stays the plain words that name the row. Only a row that is not itself a control (no `href`, no
     * `onPress`) draws it: an interactive term inside a link or a button would nest one control in another.
     */
    readonly titleContent?: ReactNode
    /** A few muted words right after the title (12): who answers for it, whose it is. They take a line of their own where the title leaves no room. */
    readonly titleNote?: string
    /** The title names an AI agent: a small neutral "AI" Chip follows it (`AgentName`). The app never places the Chip by hand. */
    readonly isAgent?: boolean
    /** The Chip's word in the app's language; "AI" when omitted. Only with `isAgent`. */
    readonly agentLabel?: string
    /**
     * The line under the name. A string is the muted description (14). A node (inline text with 16px marks: "@chatbot · [logo] Email · [logo] Chat")
     * is drawn at 12, muted, directly under the name at the identity gap; keep it to one line of inline content.
     */
    readonly description?: ReactNode
    /** The lines a string description takes before it is cut, as on a `ListBox`: 1, 2, 3, or `wrap` for every line (a review's findings). Default two, three on a phone. */
    readonly descriptionLines?: ItemDescriptionLines
    readonly leading?: ItemLeading
    /** At most two: the operational state, then one exception. */
    readonly badges?: readonly [BadgeData] | readonly [BadgeData, BadgeData]
    /** The row's destination is the page on screen (a docs or guide list): the row takes the selected fill and its link `aria-current="page"`. Not a status: `state` says how the row is doing. */
    readonly isCurrent?: boolean
    /** How the row itself is doing. The row paints its state mark and tone; nothing else changes. */
    readonly state?: PresentationState
    /** In a collection that reports outcomes: the direction of what this row reports (its leading edge). `edgeTone` draws the same edge for any other reason and wins when both are set. */
    readonly verdict?: "success" | "danger"
    /** The tone of the row's 2px leading edge (0.45.1), for a row that waits for the reader or leads the list; see `RowEdgeTone`. */
    readonly edgeTone?: RowEdgeTone
    /**
     * `unread` (0.46.0): the row has not been read. Its title takes the strong weight and an accent dot follows it, the one look of an unread row (the same fact as a
     * `ListBox` item's `emphasis: "unread"`). The dot is decorative: `unreadLabel` is the word a screen reader reads before the title.
     */
    readonly emphasis?: "unread"
    /** The word read before the title of an unread row, in the app's language ("Unread"). Without it the weight and the dot are visual only. */
    readonly unreadLabel?: string
    readonly action?: ItemAction
    /**
     * Where the command and the menu stand. `below` (default) stands them under the copy when the row is narrow (below 30rem of its
     * container); `end` keeps them at the END of the row, vertically centred against the copy, at every width (a two-line row whose
     * one short command must not take a line of its own), unless a sibling row of a narrow list stacks a state over its command: then the whole list does. `foot` (0.55.1) stands them on a row of their
     * own at the FOOT of the row, after its `detail`, on the copy's start edge, at every width: a Board card whose facts (a phone to call, a booking) are read
     * before its one command, and whose line under the name keeps the card's whole width.
     */
    readonly actionPlacement?: "below" | "end" | "foot"
    /**
     * Whether the command and the menu show while the row is at rest (0.64.16). `shown` (default): always. `hidden`: they are the row's SECONDARY commands (a Board
     * card's "Take the lead" and its ⋯ menu): drawn only while the pointer is over the row or focus is inside it, and always on a touch screen (`hover: none`), where
     * nothing can hover. Their place is kept at rest, so the row never jumps; a keyboard reaches them by Tab and they show as focus arrives.
     */
    readonly actionsAtRest?: "shown" | "hidden"
    /**
     * The command, the menu and the control are DRAWN but not pressed (0.64.80): a picture of a row, not a row someone uses (a product demo, a reel, a design board; a
     * disabled command is a different fact: it says the command is unavailable). They take no pointer, no focus and no place in the accessibility tree (`inert`), and a press
     * over them reaches the row beneath, so a pressable row still opens. The row's own title, `href` and `onPress` are untouched.
     */
    readonly actionsInert?: boolean
    readonly menu?: ItemMenu
    /** The one named field for custom drawing under the row's copy: a pre-rendered node, never a function. */
    readonly detail?: ReactNode
    /**
     * The value of a key-value row (0.37.5, list `layout="keyValue"`): `title` is the key (muted, at the start) and `value` is the content (normal text, at the end; it wraps under the key
     * on a narrow container). In a `rows` list it is the row's fact between the copy and the end group: `value`, `badges` and an end `action` (`actionPlacement: "end"`) are
     * one supported combination, one line, centred against the copy (the value is a grid track of its own, 0.37.36).
     */
    readonly value?: ReactNode
    /**
     * The whole row opens something: pressing anywhere on it (the title is the one focusable button, its hit area is the row)
     * runs this. Sibling commands and the menu stay separate targets above it. Exclusive with `href`.
     */
    readonly onPress?: () => void
    readonly drag?: RowDrag
    /**
     * One control at the END of the row, after the command and the menu: a `Select` (which agent uses this connection) or a `Switch`
     * (this agent may). It keeps its own state and label; the row draws it as it draws an action.
     */
    readonly control?: ReactNode
    /**
     * One short fact at the END of the row, before the commands (a due date, "8 min ago"): it takes the free width, then two lines, then an ellipsis. `tone="danger"`
     * for a fact that is a problem (overdue). Drawn as a Skeleton of its width while the row loads.
     */
    readonly meta?: { readonly text: string; readonly tone?: "muted" | "danger" }
    /**
     * A row of a version diff (0.37.28, GitHub-style; a block since 0.55.0): a rounded block (the control / nested-region corner) in the tone's soft pair (success, danger,
     * warning) with 12 padding on every side and a small gap from the next diff block, its gutter mark (`+` added, `−` removed, `~` changed, monospace, in the tone's ink)
     * in a column of its own beside the copy, and `diffLabel` as a visible 12 label in the tone's ink over the title. A removed row's title is struck through, its label
     * is not. The meaning is never colour alone: the glyph and the label carry it.
     */
    readonly diff?: "added" | "removed" | "changed"
    /** A changed row's change, drawn as the 12 muted line "from", the Grammar arrow icon, "to" under the title (no typed arrow, 0.55.0) (after `description`). Only with `diff: "changed"`. */
    readonly change?: { readonly from: string; readonly to: string }
    /** The visible label over a diff row's title, in the app's language ("Đang dùng", "Sau khi duyệt"); read once, before the title. Default "Added", "Removed", "Changed". */
    readonly diffLabel?: string
} & ListRowDestination

/**
 * A command on the figure itself (0.64.28, NIVO's "Trạng thái" cell: pause or resume the workflow it reports), drawn as a round `IconButton`
 * (32) at the end of the value line, the value and the button sharing one centre line. One per figure; a figure with an action has no `href`
 * (the cell is not a link when it holds a control).
 */
export type FigureAction = {
    /** The accessible name, said as the command ("Tạm dừng", "Chạy lại"). */
    readonly label: string
    /** The app's glyph for the command (a pause, a play). */
    readonly source: IconSource
    readonly onPress: () => void
    readonly isPending?: boolean
    readonly isDisabled?: boolean
}

/**
 * A flag on a figure (0.64.72: no dot, a chip under the value): a short soft chip in the figure's foot, in the app's words, saying what to do
 * ("Cần cập nhật", "Kiểm tra ngay"). `tone` is stated (the Grammar `Badge` soft pair). The app passes it only when the figure needs the reader's attention
 * (a count above zero); the label and the value stay neutral.
 */
export type FigureFlag = {
    readonly text: string
    readonly tone: "warning" | "danger" | "info" | "success"
}

/**
 * A figure's change against its last period (0.64.71): signed words such as "+12%" or "−4%" in a soft chip right after the
 * value (the Grammar `Badge`, a chip of the soft pair: the only place a soft ramp paints in a figure). `tone` is stated, never inferred from the
 * sign: `success` for a good change, `danger` for a bad one (a cost that rose), `neutral` for no change or one that is neither.
 */
export type FigureDelta = {
    readonly text: string
    readonly tone: "success" | "danger" | "neutral"
}

/** One key figure of a `Section kind="figures"` strip; its optional destination belongs to the whole figure cell. */
export type Figure = {
    readonly id: string
    /** What the figure measures. */
    readonly term: string
    readonly value: string | number
    /** A soft chip under the value, on the figure's foot line (`FigureFlag`). Not drawn while loading. The value is ALWAYS the foreground: a flag never tints the digits. */
    readonly flag?: FigureFlag
    /** Follows the value in a lighter face. */
    readonly unit?: string | number
    /** The change against the last period, a soft chip right after the value and its unit (`FigureDelta`). Not drawn while loading. */
    readonly delta?: FigureDelta
    /** Its source or its time, under the value. */
    readonly meta?: string
    /**
     * The direction of the change `meta` reports. The meta line starts with a mark in the tone: `up` a triangle up in the success pair,
     * `down` a triangle down in the danger pair (swapped by `trendSense="lower-is-better"`), `flat` a neutral dash. The mark is
     * decorative; the direction is also said in words (`trendLabel`). Needs `meta`.
     */
    readonly trend?: "up" | "down" | "flat"
    /** Which way is good. `higher-is-better` (default): up is success, down is danger. `lower-is-better` (a cost, a churn): the pairs swap. */
    readonly trendSense?: "higher-is-better" | "lower-is-better"
    /** The direction in words for assistive technology, read before the meta (e.g. "Tang", "Giam"). Default "Up", "Down", "No change". */
    readonly trendLabel?: string
    /**
     * The figure's trend chart under the value and meta: the app passes a `Sparkline` of `@starci/grammar/core/ext/recharts`
     * (core never imports an ext, so the figure takes the drawn chart, not its numbers). Follows the region's loading itself.
     */
    readonly trendChart?: ReactNode
    readonly icon?: IconSource
} & FigureDestination

type FigureDestination = (Pick<LinkProps, "href" | "onFollow" | "isDisabled"> & { readonly action?: never }) | {
    readonly href?: never
    readonly onFollow?: never
    readonly isDisabled?: never
    /** The figure's own command at the end of its value line (`FigureAction`); never with `href`. */
    readonly action?: FigureAction
}

export type CardHead = {
    readonly label?: string
    /** The label names an AI agent: a small neutral "AI" Chip follows it in the head (`AgentName`). */
    readonly isAgent?: boolean
    /** The Chip's word in the app's language; "AI" when omitted. Only with `isAgent`. */
    readonly agentLabel?: string
    readonly ariaLabel?: string
    /*
     * A card head has NO description, subtitle or count: the head is the label, one fact and one end action. A line that explains the
     * card's data (a legend, a source, a period) goes in `note`; a line that explains a row is that row's own subtitle.
     */
    /** One short fact beside the label. */
    readonly fact?: string
    /** The one action at the end of the label row: a `Link variant="head"` or an info `IconButton`. It stands at the end, after `fact`. */
    readonly labelEnd?: ReactNode
    /** Outline rank of the visible `label` (default 3): the rank below the nearest heading above the card. */
    readonly headingLevel?: SurfaceHeadingLevel
}

export type WholeCardAction =
    | { readonly kind: "link"; readonly href: string; readonly label: string }
    | { readonly kind: "button"; readonly press: () => void; readonly label: string }

/** What a tile is marked with: a logo, a glyph or a person. */
export type TileMark =
    | { readonly logo: ImageData; readonly icon?: never; readonly avatar?: never }
    | { readonly icon: IconSource; readonly logo?: never; readonly avatar?: never }
    | { readonly avatar: AvatarData; readonly logo?: never; readonly icon?: never }

/** A tile reserves the same media frame for an image and for a known missing image. */
export type TilePoster = {
    /** Landscape is the default 4:3 frame; unresolved content uses this same ratio. */
    readonly aspect?: "square" | "landscape" | "portrait"
    readonly fit?: ImageProps["fit"]
    /**
     * Full-bleed cover (0.47.2): the poster sits flush against the card's top and both side edges (no gap between the card's edge and the picture),
     * clipped by the card's top corners; the name, badges, facts and figure keep their padding below it. Works with every `aspect` and `fit`,
     * the absence frame and the loading skeleton. Default `false`: the poster sits inside the padding.
     */
    readonly bleed?: boolean
} & (
    | {
        readonly image: ImageFacts & MediaSourceRef
        readonly absence?: never
    }
    | { readonly absence: string; readonly image?: never }
)

/** A tile names itself by a mark, by a poster, or (0.47.1) by its name alone: a table of a floor plan, a product with no picture yet. */
type TileIdentity =
    | { readonly mark: TileMark; readonly poster?: undefined }
    | { readonly poster: TilePoster; readonly mark?: TileMark }
    | { readonly mark?: undefined; readonly poster?: undefined }

/**
 * One stronger plain value at the START of the action row (a price, a count): bold text, no chip, truncating on one line; the `action`
 * and the `menu` stay at the end of the same row. A tile with a `figure` has no single `badge` (the foot holds one or the other).
 */
type TileFigure =
    | { readonly figure?: undefined }
    | { readonly figure: string; readonly badge?: undefined }

type TileBadges =
    | { readonly badge?: BadgeData; readonly badges?: undefined }
    | { readonly badge?: undefined; readonly badges: readonly [BadgeData] | readonly [BadgeData, BadgeData] | readonly [BadgeData, BadgeData, BadgeData] }

/** The tile owns its identity, media, supporting facts, one visible action and any overflow commands. */
export type TileData = {
    readonly name: string
    /** The tile names an AI agent (0.55.0): a small neutral "AI" Chip follows its name (`AgentName`), as on a ListRow title and a card head. */
    readonly isAgent?: boolean
    /** The Chip's word in the app's language; "AI" when omitted. Only with `isAgent`. */
    readonly agentLabel?: string
    /** A muted small line under the name, beside the mark (who made it, which version, which category). */
    readonly byline?: string
    readonly description?: string
    /** Short factual lines, separate from the name and the operational badges: one muted line each (a string is one line). */
    readonly facts?: string | readonly string[]
    /**
     * The tile's state in words at the TOP END of its first line (0.64.47; a provider tile: "1 tài khoản · Lỗi", "Chưa kết nối"): a dot of the tone and the words, one line,
     * truncating. It is not a command and not a chip: a tile with a `wholeAction` stays one link. The tile draws no foot when the status is all it has to say.
     */
    readonly status?: { readonly label: string; readonly tone?: BadgeTone }
} & TileIdentity & TileBadges & TileFigure & (
    /** 0.37.8: a whole-card action may carry the `menu` (the card's ⋯): the trigger stands above the whole-card link and never follows it; `action` stays exclusive. */
    | { readonly wholeAction: WholeCardAction; readonly action?: undefined; readonly menu?: ItemMenu }
    | { readonly action?: ItemAction; readonly menu?: ItemMenu; readonly wholeAction?: undefined }
)
