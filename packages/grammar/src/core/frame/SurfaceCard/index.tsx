"use client"

import { toneEdgeProps, type ToneEdge } from "../../toneEdge.js"
import { Card } from "@heroui/react"
import { DropdownMenu } from "../../branch/DropdownMenu/index.js"
import { AgentName } from "../../leaf/AgentName/index.js"
import { IconButton } from "../../leaf/IconButton/index.js"
import { useId, type ReactNode } from "react"
import { SurfaceNesting, assertNoSurfaceInSurface, useIsFeaturedSurface, useSurfaceHost } from "../../surfaceContext.js"
import { useBentoContext } from "../../bentoContext.js"
import { assertPresentationState, treatmentFor, type PresentationState } from "../../state.js"
import type { CardHead, ItemMenu, TileData, WholeCardAction } from "../../surfaceCardData.js"
import { VerticalScrollRegionPart } from "../VerticalScrollRegion/index.js"
import { DEFAULT_SURFACE_HEADING_LEVEL, Label, type SurfaceHeadingLevel } from "../../leaf/Label/index.js"
import { Sublabel } from "../../leaf/Sublabel/index.js"
import { Text } from "../../leaf/Text/index.js"
import { GroundContext } from "../../groundContext.js"
import { ErrorView, type ErrorData } from "../../loadingState.js"
import { LoadingScope, useIsLoading } from "../../regionScope.js"
import { CardActionsScope } from "../../zoneContext.js"
import { SurfaceCardTile } from "./SurfaceCardTile.js"
import { HeroEllipsisHorizontal } from "../../leaf/Icon/heroicons.js"
import {
    getSurfaceCardClassName,
    surfaceActionsClassName,
    surfaceClassName,
    surfaceContentClassName,
    surfaceFactClassName,
    surfaceLabelClassName,
    surfaceNoteClassName,
    type SurfaceCardMeasure,
} from "./classNames.js"

export type {
    AvatarData, BadgeData, CardHead, Figure, ImageData, ItemAction, ItemLeading, ItemMenu, ListRowData, TileData, TileMark, TilePoster, WholeCardAction,
} from "../../surfaceCardData.js"
import { Stand, useStanding } from "../../standingContext.js"

/** A group inside a labelled section: named by a Sublabel 8px above the card, never by a second Label; `sublabel` and `label` are never given together. */
type Sublabelled = { readonly sublabel: string; readonly label?: undefined; readonly ariaLabel?: string }
type OptionallyNamed = { readonly label?: string; readonly ariaLabel?: string; readonly sublabel?: undefined } | Sublabelled

type Head = Omit<CardHead, "label" | "ariaLabel">

/** The tone of a card's status edge (body/spotlight) or soft status ground (tile): every Grammar tone (`toneEdge.ts`). */
export type SurfaceCardTone = ToneEdge

/** The tone of a highlighted card's travelling streak (`isHighlight`): danger or warning only; any other `tone` draws the danger streak. */
export type SurfaceCardHighlightTone = "danger" | "warning"

const highlightToneOf = (tone: SurfaceCardTone | undefined): SurfaceCardHighlightTone => (tone === "warning" ? "warning" : "danger")

/** What every card has: a note under it, a skeleton state, a presentation state, a height and a measure. */
type Shell = {
    /** A note under the card: a small muted line, full width. */
    readonly note?: ReactNode
    /**
     * The first read has no data yet (knowledge STATE-8): the card keeps its ready geometry, drawn from the content it was
     * given, with the label kept. A refresh that has data is not loading. A card inside a loading region follows the region.
     */
    readonly isLoading?: boolean
    /** The read failed: the card keeps its label and draws this in place of its content. Loading comes first, then error. */
    readonly error?: ErrorData
    /** How the subject is doing; paints nothing new, exposes `data-grammar-state` for the family. */
    readonly state?: PresentationState
    /** Let a peer grid stretch the complete card (a card that fills the height its host gives it). */
    readonly height?: "fill"
    /**
     * Status tone of the card: on `body`/`spotlight` it draws the 1px edge in the tone's standard border token (`--<tone>-border`,
     * 0.55.0: "card chờ duyệt có viền vàng" is `tone="warning"`) while the fill stays the surface; on `tile` a non-neutral status
     * tone (`accent`, `success`, `info`, `warning`, `danger`) paints the tile's soft ground pair (`--<tone>-soft` / `--<tone>-soft-foreground`).
     * On Core a `danger` card also glows: three beats when it arrives, then a faint rest; it says something is broken or blocked, never that it is important.
     * Always state the status in words too (a badge, a status, a needs-you line).
     */
    readonly tone?: SurfaceCardTone
    /**
     * The ONE card on a page that waits on the reader right now: its edge stays the neutral `--border` all round, and the only colour is
     * one short solid streak in the strong colour of `tone` (`danger`, the default, or `warning`: `--danger`, `--warning`) travelling round the edge, one lap per
     * `--grammar-loop-highlight` (2.6 s). No tint, no glow, no tone border on the rest of the edge. Under reduced motion the streak stands still at the
     * top-left corner on a 2px neutral edge. At most one highlighted card per page (`DNA-COMMON-ONE-HIGHLIGHT-CARD`); say why in words too.
     */
    readonly isHighlight?: boolean
    /**
     * Grammar-owned width contract. `content` (default): the card fills its host. `narrow`: capped at 30rem, left-aligned. A card
     * inside a message is `MessageBubble content="card"`, never a SurfaceCard. `formCompact`: the centred form measure of the one form that has no page around it (sign-in).
     */
    readonly measure?: SurfaceCardMeasure
}

/**
 * An object whose face is free content (a message, an approval, a receipt, a plan): its own facts, copy and controls, inset by the
 * card padding.
 */
type BodyCard = Shell & OptionallyNamed & Head & {
    readonly kind?: "body"
    readonly children: ReactNode
    /** The whole card is one destination or command; the card then holds no control of its own. */
    readonly wholeAction?: WholeCardAction
    /** The card's ⋯ actions, with or without a `wholeAction`: the trigger stands at the top end above the whole-card link and is its own tab stop. */
    readonly menu?: ItemMenu
    /**
     * The one band of commands at the foot of the object (approve and decline, reconnect, choose): under a `--separator` hairline,
     * padded by the row step and the card's inline padding. It holds buttons and links; `Tabs`, `SearchField` and `Divider` are refused there.
     */
    readonly actions?: ReactNode
}

/**
 * A spotlight card: a featured showcase object (a flagship solution, a featured article, a comparison panel) with open inset,
 * overlay corner radius, Grammar-owned soft ground, and an optional full-bleed `media` half beside the content on wide viewports.
 */
type SpotlightCard = Omit<BodyCard, "kind"> & {
    readonly kind: "spotlight"
    /** Full-bleed media (typically an `Image`) drawn beside the content on wide viewports and above it on narrow ones. */
    readonly media?: ReactNode
}

/**
 * A tile: a peer you recognise and open (a provider, a connector). It has no `label`, `fact` or `labelEnd`: its name
 * sits inside with its mark or media, supporting facts and one action with optional overflow commands.
 */
type TileCard = Shell & TileData & {
    readonly kind: "tile"
    readonly headingLevel?: SurfaceHeadingLevel
    readonly label?: undefined
    readonly fact?: undefined
    readonly labelEnd?: undefined
}

export type SurfaceCardProps = BodyCard | SpotlightCard | TileCard

/**
 * The one card: ONE object with its own face (a customer, an agent, a provider, a plan, a message, an approval), never a collection.
 * A list is `Section kind="list"`, a table is a flat `DataTable` under its `Section`, a strip of figures is `Section kind="figures"`, facts
 * are a `DescriptionList` and a choice is a `RadioGroup` or `CheckboxGroup`: none of them is a card. Two kinds: `tile` (the mark or
 * media, the name, facts, one action and a menu) and `body` (the default: free content, with an optional foot band of `actions`).
 *
 * A card that heads a group has a `label`, drawn outside the material as an unpainted row above it; a tile has its `name` and mark or
 * media drawn inside. Every card is white with a 1px `--border` edge, the card radius and no shadow, on every ground. A card never
 * stands inside another card (development throws).
 */
export const SurfaceCard = (props: SurfaceCardProps) => {
    const host = useSurfaceHost()
    assertNoSurfaceInSurface(host)
    const kind = props.kind ?? "body"
    const headingId = useId()
    const state = props.state ?? "neutral"
    assertPresentationState(state)
    const stateTreatment = treatmentFor(state)
    const isLoading = useIsLoading(props.isLoading)
    const height = props.height ?? (props.kind === "tile" ? "fill" : "auto")
    const disabled = isLoading || state === "unavailable" || state === "pending"
    const isTile = props.kind === "tile"
    const body = props.kind === "tile" ? undefined : props
    const spotlightMedia = props.kind === "spotlight" ? props.media : undefined
    const tileGround = isTile && props.isHighlight !== true && props.tone !== undefined && props.tone !== "neutral" ? props.tone : undefined
    const labelled = body?.label
    const sublabel = body?.sublabel
    const accessibleName = isTile ? props.name : props.ariaLabel ?? props.label ?? sublabel
    const headingLevel = props.headingLevel ?? DEFAULT_SURFACE_HEADING_LEVEL
    const measure: SurfaceCardMeasure = props.measure ?? "content"
    const featured = useIsFeaturedSurface()
    const { isOnHost, isInOverlay } = useStanding()
    const isFeatured = !isTile && featured
    const wholeAction = isTile ? props.wholeAction : body?.wholeAction
    const actions = body?.actions
    const hasNamedHeading = labelled !== undefined

    const rootContract = wholeAction === undefined ? undefined : "SURFACE-4"
    const contentContract = ["SURFACE-2", "OVERFLOW-2", "BOUNDARY-6"].join(" ")

    const action = wholeAction?.kind === "link" ? (
        <a
            aria-disabled={disabled || undefined}
            aria-label={wholeAction.label}
            data-grammar-whole-action="link"
            href={disabled ? undefined : wholeAction.href}
            tabIndex={disabled ? -1 : undefined}
        />
    ) : wholeAction?.kind === "button" ? (
        <button
            aria-label={wholeAction.label}
            data-grammar-whole-action="button"
            disabled={disabled}
            onClick={wholeAction.press}
            type="button"
        />
    ) : null

    const failure = isLoading ? undefined : props.error
    const rawFace = props.kind === "tile"
        ? <SurfaceCardTile data={props} headingId={headingId} headingLevel={headingLevel} isLoading={isLoading} isDisabled={disabled} />
        : <LoadingScope isLoading={isLoading}>{props.children}</LoadingScope>
    const face = tileGround !== undefined
        ? <GroundContext.Provider value={true}>{rawFace}</GroundContext.Provider>
        : rawFace

    const inBentoFeatured = useBentoContext()?.isFeatured === true
    // A second card on a white host, with no ground of its own, is a grey fill for what stands in it.
    const isFill = isOnHost === true && props.isHighlight !== true && tileGround === undefined && !isFeatured
    const surface = (
        <Card.Content
            aria-label={labelled === undefined && !isTile ? accessibleName : undefined}
            aria-labelledby={labelled !== undefined || isTile ? headingId : undefined}
            aria-busy={isLoading || undefined}
            data-grammar-loading-region={isLoading ? "true" : undefined}
            className={surfaceClassName}
            data-contract={contentContract}
            data-grammar-frame="bounded"
            data-grammar-surface-kind={kind}
            data-grammar-surface-height={height}
            data-grammar-state={state}
            data-grammar-treatment={stateTreatment.tone}
            data-grammar-surface-featured={isFeatured ? "true" : undefined}
            data-grammar-in-overlay={isInOverlay === true ? "true" : undefined}
            data-grammar-in-bento-featured={inBentoFeatured ? "true" : undefined}
            {...(props.isHighlight === true || tileGround !== undefined ? {} : toneEdgeProps(props.tone))}
            data-grammar-surface-highlight={props.isHighlight === true ? highlightToneOf(props.tone) : undefined}
            data-grammar-surface-ground={tileGround}
            data-grammar-surface-split={spotlightMedia === undefined ? undefined : "true"}
            data-grammar-surface-bleed={props.kind === "tile" && props.poster?.bleed === true ? "true" : undefined}
        >
            <Stand isOnHost isRaised {...(isFill ? { isOnFill: true } : {})}>
            {spotlightMedia === undefined || failure !== undefined ? null : (
                <div className="starci-core-surface-media" data-grammar-surface-media="true">
                    <LoadingScope isLoading={isLoading}>{spotlightMedia}</LoadingScope>
                </div>
            )}
            <VerticalScrollRegionPart
                className={surfaceContentClassName}
                data-contract="PADDING-4"
                data-grammar-surface-content="true"
                isScrollable={false}
            >
                {failure === undefined ? face : <ErrorView error={failure} />}
            </VerticalScrollRegionPart>
            {actions === undefined || failure !== undefined ? null : (
                <div className={surfaceActionsClassName} data-grammar-surface-actions="true" data-contract="GAP-2">
                    <LoadingScope isLoading={isLoading}><CardActionsScope>{actions}</CardActionsScope></LoadingScope>
                </div>
            )}
            {action}
            {body?.menu === undefined ? null : (
                <span className="starci-core-body-menu" data-grammar-body-menu="true">
                    {isLoading || disabled ? (
                        <IconButton label={body.menu.label} source={HeroEllipsisHorizontal} variant="border" isLoading={isLoading} isDisabled={disabled} />
                    ) : (
                        <DropdownMenu
                            placement="bottom end"
                            entries={body.menu.entries}
                            trigger={<IconButton label={body.menu.label} source={HeroEllipsisHorizontal} variant="border" />}
                        />
                    )}
                </span>
            )}
            </Stand>
        </Card.Content>
    )

    const content = (
        <Card.Root
            className={getSurfaceCardClassName(measure) ?? ""}
            data-contract={rootContract}
            data-grammar-frame="bounded"
            data-grammar-surface-kind={kind}
            data-grammar-surface-height={height}
            data-grammar-interaction={wholeAction === undefined ? "static" : "whole-action"}
            data-grammar-surface-labelled={hasNamedHeading ? "true" : "false"}
            data-grammar-surface-sublabel={sublabel === undefined ? undefined : "true"}
            data-grammar-surface-card="true"
            data-grammar-nesting="surface"
            data-grammar-surface-featured={isFeatured ? "true" : undefined}
            data-component="SurfaceCard"
            data-tier="frame"
            render={(cardProps) => <section {...cardProps} />}
            variant="transparent"
        >
            {sublabel === undefined ? null : <Sublabel>{sublabel}</Sublabel>}
            {body === undefined || labelled === undefined ? null : (
                <Card.Header className={surfaceLabelClassName} data-contract="GAP-2" data-grammar-surface-label="true" data-grammar-label-end={body.labelEnd === undefined ? "false" : "true"}>
                    <AgentName isAgent={body.isAgent === true} {...(body.agentLabel === undefined ? {} : { agentLabel: body.agentLabel })} name={<Label as={`h${headingLevel}`} id={headingId}>{labelled}</Label>} />
                    {body.fact === undefined ? null : <span className={surfaceFactClassName} data-contract="TONE-2 FONT-2">{body.fact}</span>}
                    {body.labelEnd === undefined ? null : <span className="starci-core-surface-label-end">{body.labelEnd}</span>}
                </Card.Header>
            )}
            {surface}
            {props.note === undefined ? null : (
                <div className={surfaceNoteClassName} data-grammar-surface-note="true">
                    {typeof props.note === "string" ? <Text role="caption" tone="muted">{props.note}</Text> : props.note}
                </div>
            )}
        </Card.Root>
    )
    return <SurfaceNesting host="card">{content}</SurfaceNesting>
}
