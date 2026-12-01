"use client"

import type { ReactNode } from "react"
import { Avatar } from "../../leaf/Avatar/index.js"
import type { AvatarData } from "../../surfaceCardData.js"
import { Icon, type IconSource } from "../../leaf/Icon/index.js"
import { Skeleton } from "../../leaf/Skeleton/index.js"
import type { NoChildren } from "../../tier.js"
import { withRegionLoading } from "../../regionScope.js"

/**
 * The person or agent a fact names, as the `AvatarData` a row's `leading.avatar` carries (name, seed, src, kind, the app's own `tone` slot): its picture, else
 * its initials on its plate (the `Avatar` rules), so the head draws the same avatar as every other screen of the app.
 */
export type MetaFactAvatar = AvatarData

/**
 * What leads a fact: the app's glyph (16, muted, the control size beside words), or the AVATAR of the person or agent the fact names (24, `Avatar size="sm"`,
 * 0.64.28): an "Agent" or "Phụ trách" fact leads with who it is, never with a generic person glyph.
 */
export type MetaFactLead = { readonly icon: IconSource; readonly avatar?: never } | { readonly avatar: MetaFactAvatar; readonly icon?: never }

export type MetaFact = {
    readonly id: string
    /** The fact's name in the muted ink, followed by " ·" ("Agent ·", "Phụ trách ·"); left out, the value stands alone after its lead. */
    readonly label?: string
    readonly lead?: MetaFactLead
    /** The fact: words, a `Link`, a `Badge` when the fact is a settled outcome. */
    readonly value: ReactNode
}

export type MetaFactsProps = NoChildren & {
    readonly items: ReadonlyArray<MetaFact>
    readonly isLoading?: boolean
}

/**
 * The labelled facts of a page head or a pane head (its `meta` slot, 0.64.28): one wrapping line of facts, a section gap between facts and an identity
 * gap inside one, each fact its lead (a glyph or an avatar), its muted label with " ·", then its value, every part on one centre line. A real list:
 * a screen reader hears how many facts there are. A fact with nothing stored is left out by the app, never drawn empty.
 */
const MetaFactsInner = ({ items, isLoading = false }: MetaFactsProps) => (
    <ul className="starci-core-meta-facts" data-tier="composite" data-component="MetaFacts" data-contract="FONT-1" {...(isLoading ? { "aria-busy": true } : {})}>
        {items.map((fact) => (
            <li key={fact.id} className="starci-core-meta-fact" data-grammar-meta-fact-lead={fact.lead === undefined ? "none" : fact.lead.avatar === undefined ? "icon" : "avatar"}>
                {fact.lead === undefined ? null : fact.lead.avatar === undefined ? (
                    <Icon source={fact.lead.icon} usage="control" isLoading={isLoading} />
                ) : (
                    <Avatar
                        name={fact.lead.avatar.name}
                        size="sm"
                        isDecorative
                        isLoading={isLoading}
                        {...(fact.lead.avatar.src === undefined ? {} : { src: fact.lead.avatar.src })}
                        {...(fact.lead.avatar.seed === undefined ? {} : { seed: fact.lead.avatar.seed })}
                        {...(fact.lead.avatar.kind === undefined ? {} : { kind: fact.lead.avatar.kind })}
                        {...(fact.lead.avatar.tone === undefined ? {} : { tone: fact.lead.avatar.tone })}
                    />
                )}
                {fact.label === undefined ? null : <span className="starci-core-meta-fact-label">{`${fact.label} ·`}</span>}
                <span className="starci-core-meta-fact-value">{isLoading ? <Skeleton shape="text" /> : fact.value}</span>
            </li>
        ))}
    </ul>
)

export const MetaFacts = withRegionLoading(MetaFactsInner)
