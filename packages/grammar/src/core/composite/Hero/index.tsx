"use client"

import type { ReactNode } from "react"
import { Badge } from "../../leaf/Badge/index.js"
import { Button } from "../../leaf/Button/index.js"
import { Heading } from "../../leaf/Heading/index.js"
import { Text } from "../../leaf/Text/index.js"
import { Breadcrumbs, type BreadcrumbItem } from "../Breadcrumbs/index.js"
import { useIsLoading } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"

/** One action of a Hero: either a destination (`href`) or a same-document command (`onPress`), never both. */
export type HeroAction =
    | {
        readonly label: string
        readonly href: string
        readonly onPress?: never
        readonly isDisabled?: boolean
        readonly isPending?: boolean
        readonly endArrow?: boolean
    }
    | {
        readonly label: string
        readonly onPress: () => void
        readonly href?: never
        readonly isDisabled?: boolean
        readonly isPending?: boolean
        readonly endArrow?: boolean
    }

/** Optional hierarchical breadcrumb trail shown above a Hero heading. */
export type HeroBreadcrumbs = {
    /** Accessible name for the trail landmark, e.g. "Breadcrumb". */
    readonly label: string
    readonly items: ReadonlyArray<BreadcrumbItem>
    readonly onAction?: (id: string) => void
}

export type HeroProps = NoChildren & {
    /** Semantic heading outline level: `1` for the page's opening hero (default), `2` for a closing band or secondary hero. */
    readonly headingLevel?: 1 | 2
    /** Optional breadcrumb trail above the hero heading. */
    readonly breadcrumbs?: HeroBreadcrumbs
    /** Optional short category or context label above the heading. */
    readonly eyebrow?: string
    /** The hero headline. */
    readonly title: string
    /** Optional supporting sentence under the title. */
    readonly description?: string
    /** Primary call to action (`Button variant="primary"`). */
    readonly primaryAction?: HeroAction
    /** Secondary action beside the primary (`Button variant="border"`). */
    readonly secondaryAction?: HeroAction
    /** Optional short qualifying note or motto under the actions. */
    readonly note?: string
    /** Optional supporting content under the actions (checklist, status strip, search field, or notify form). */
    readonly supporting?: ReactNode
    /** Optional visual or product stage beside the copy. When omitted, `Hero` automatically centres its copy column. */
    readonly media?: ReactNode
    /** The hero content is unresolved (STATE-8): keeps the ready box under a shimmer; a loading region is inherited. */
    readonly isLoading?: boolean
}

const renderAction = (action: HeroAction, variant: "primary" | "border", isLoading: boolean) => {
    const common = {
        width: "fill-narrow" as const,
        isLoading,
        ...(action.isDisabled === undefined ? {} : { isDisabled: action.isDisabled }),
        ...(action.isPending === undefined ? {} : { isPending: action.isPending }),
        ...(action.endArrow === true ? { endArrow: true } : {}),
    }
    if (action.href !== undefined) {
        return variant === "primary"
            ? <Button variant="primary" href={action.href} {...common}>{action.label}</Button>
            : <Button variant="border" href={action.href} {...common}>{action.label}</Button>
    }
    return variant === "primary"
        ? <Button variant="primary" onPress={action.onPress} {...common}>{action.label}</Button>
        : <Button variant="border" onPress={action.onPress} {...common}>{action.label}</Button>
}

/**
 * The opening or closing hero of a page: a display headline, supporting copy and actions, paired with optional
 * media in a responsive split or centred automatically when no media is present.
 * Contract: FONT-6 GAP-3 GAP-4 GAP-5 STATE-8.
 */
export const Hero = ({
    headingLevel = 1,
    breadcrumbs,
    eyebrow,
    title,
    description,
    primaryAction,
    secondaryAction,
    note,
    supporting,
    media,
    isLoading: ownLoading,
}: HeroProps) => {
    const isLoading = useIsLoading(ownLoading)
    const hasMedia = media !== undefined
    const hasActions = primaryAction !== undefined || secondaryAction !== undefined
    return (
        <div
            data-tier="composite"
            data-component="Hero"
            data-has-media={hasMedia ? "true" : "false"}
            data-contract="FONT-6 GAP-3 GAP-4 GAP-5 STATE-8"
            className="starci-core-hero"
            {...(isLoading ? { "data-loading": "true", "aria-busy": "true" } : {})}
        >
            <div className="starci-core-hero-copy">
                {breadcrumbs === undefined ? null : (
                    <Breadcrumbs
                        label={breadcrumbs.label}
                        items={breadcrumbs.items}
                        {...(breadcrumbs.onAction === undefined ? {} : { onAction: breadcrumbs.onAction })}
                    />
                )}
                <div className="starci-core-hero-head">
                    {eyebrow === undefined ? null : <Badge isLoading={isLoading}>{eyebrow}</Badge>}
                    <Heading level={headingLevel} scale="display" isLoading={isLoading}>{title}</Heading>
                    {description === undefined ? null : <Text role="lead" tone="muted" isLoading={isLoading}>{description}</Text>}
                </div>
                {hasActions ? (
                    <div className="starci-core-hero-actions">
                        {primaryAction === undefined ? null : renderAction(primaryAction, "primary", isLoading)}
                        {secondaryAction === undefined ? null : renderAction(secondaryAction, "border", isLoading)}
                    </div>
                ) : null}
                {note === undefined ? null : <Text role="caption" tone="muted" isLoading={isLoading}>{note}</Text>}
                {supporting === undefined ? null : <div className="starci-core-hero-supporting">{supporting}</div>}
            </div>
            {media === undefined ? null : (
                <div className="starci-core-hero-media" aria-hidden={isLoading || undefined}>
                    {media}
                </div>
            )}
        </div>
    )
}
