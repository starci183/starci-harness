"use client"

import type { ReactNode } from "react"
import type { IconSource } from "../../leaf/Icon/index.js"
import { IconTile } from "../../leaf/IconTile/index.js"
import { Text } from "../../leaf/Text/index.js"
import { withRegionInert } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"

/** The mark of a target: the app's logo of the service (decorative, the name under it is the label), or a glyph for a command such as "Khác". */
type ShareTargetMark = { readonly logo: ReactNode; readonly source?: never } | { readonly source: IconSource; readonly logo?: never }

/** Where a target leads: another site, opened in a new tab, or a command of the page (the system's own share sheet). */
type ShareTargetAction = { readonly href: string; readonly onPress?: () => void } | { readonly onPress: () => void; readonly href?: never }

/** One place to send the thing to: its mark, its name and what a press does. */
export type ShareTarget = ShareTargetMark & ShareTargetAction & {
    readonly id: string
    /** The name under the mark ("Facebook", "Khác"), which is also the accessible name of the whole target. */
    readonly label: string
}

export type ShareTargetsProps = NoChildren & {
    /** The accessible name of the row ("Chia sẻ qua"), in the app's language. */
    readonly label: string
    /** The targets in the order they stand; links and commands are drawn alike. */
    readonly targets: ReadonlyArray<ShareTarget>
}

const TARGET_CLASS_NAME = "starci-core-share-target"

const Face = ({ target }: { readonly target: ShareTarget }) => (
    <>
        {target.source === undefined
            ? <span aria-hidden="true" className="starci-core-share-target-logo">{target.logo}</span>
            : <span aria-hidden="true"><IconTile source={target.source} /></span>}
        <Text>{target.label}</Text>
    </>
)

const ShareTargetsInner = ({ label, targets }: ShareTargetsProps) => (
    <ul className="starci-core-share-targets" aria-label={label} data-component="ShareTargets" data-tier="composite">
        {targets.map((target) => (
            <li key={target.id} className="starci-core-share-targets-item">
                {target.href === undefined ? (
                    <button type="button" className={TARGET_CLASS_NAME} data-grammar-share-target={target.id} onClick={() => target.onPress()}><Face target={target} /></button>
                ) : (
                    <a className={TARGET_CLASS_NAME} data-grammar-share-target={target.id} href={target.href} target="_blank" rel="noopener noreferrer" onClick={() => target.onPress?.()}><Face target={target} /></a>
                )}
            </li>
        ))}
    </ul>
)

/**
 * Use when a link is sent to one of several places; not for ordinary commands: `Button`.
 *
 * COMPOSITE - `ShareTargets`: the row of places a link can be sent to. Every target is one equal cell, the whole of it the press target (at least the 44
 * touch size on both axes): the mark on the quiet round tile of a row (a glyph through `IconTile`, a logo at the same glyph size on the same plate), its name centred under it. A target that leaves the app is a real link
 * opened in a new tab; a command of the page (the system's share sheet) is a button; both look the same. Cells share the width and wrap when it runs out.
 * The app gives the logos (Grammar ships no brand logos), the names and the addresses. The mark is silent, the name is the label.
 */
export const ShareTargets = withRegionInert(ShareTargetsInner)
