"use client"

import { createContext, createElement as h, useContext, type ReactElement, type ReactNode, type SVGProps } from "react"
import { IconTile, type AvatarChannel, type AvatarMark, type IconSource, type TileActivity } from "../../../index.js"
import { AvatarGroup } from "../../../composite/AvatarGroup/index.js"
import { CHANNEL_LOGOS } from "../../../logos/channelLogos.js"
import { heroicon } from "../../../leaf/Icon/heroicons.js"
import { STEP_ROW } from "../stepCardSize.js"

/**
 * The provider a step acts on, drawn in the place of its glyph: a channel the Grammar knows by name, or the logo the app holds, as the node or icon source of an
 * `AvatarMark` (its `color` inks a one-colour logo) or as a picture's address (`src`, a data URI or a URL). One with no logo in it leaves the step its glyph.
 */
export type StepMark = AvatarChannel | (Pick<AvatarMark, "logo" | "color"> & { readonly src?: string })

/** One person a step is given to: the name (and the initials of one with no picture) and, in the list of all of them, a line such as the role. */
export interface StepPerson {
    readonly id: string
    readonly name: string
    readonly src?: string
    readonly line?: string
}

/** Who a step is given to: the persons, or `placeholder`, the app's words for whoever it will be ("Whoever holds the record") while nobody is known yet. */
export type StepPeople = readonly StepPerson[] | { readonly placeholder: string }

/** What a step is given: the provider it acts on and the people it waits for. Every step's row takes it. */
export interface StepGiven {
    /** The provider the step acts on: its logo stands in the tile in place of the glyph. */
    readonly mark?: StepMark
    /** The people the step is given to, at the end of its row: three faces, then "+n" for the rest; hover, focus or a tap opens the list of all of them. */
    readonly people?: StepPeople
    /** What the people do, over their list and as its name, the app's words ("5 people can approve"). Required with a list of persons. */
    readonly peopleLabel?: string
    /** The app's words for the people the "+n" stands for ("2 more people"); the figure alone when left out. */
    readonly morePeopleLabel?: (hidden: number) => string
}

/** Heroicons `user`: a person not known yet. */
const HeroUser = heroicon(["M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z"])

const isSource = (logo: AvatarMark["logo"]): logo is IconSource => typeof logo === "function" || (typeof logo === "object" && logo !== null && "render" in logo)

/** What a mark draws: the logo's own drawing, or undefined when it has none and the step keeps its glyph. */
const drawingOf = (mark: StepMark | undefined, props: SVGProps<SVGSVGElement>): ReactNode => {
    if (mark === undefined || mark === "email") return undefined
    if (typeof mark === "string") {
        const logo = CHANNEL_LOGOS[mark] as (typeof CHANNEL_LOGOS)[keyof typeof CHANNEL_LOGOS] | undefined
        return logo === undefined ? undefined : h("svg", { ...props, viewBox: "0 0 24 24", fill: "currentColor", style: { color: "color" in logo ? logo.color : undefined } }, h("path", { d: logo.path }))
    }
    if (mark.src !== undefined && mark.src !== "") return h("img", { className: "starci-step-logo", src: mark.src, alt: "", draggable: false })
    if (mark.logo === undefined || mark.logo === null || mark.logo === false) return undefined
    const drawn = isSource(mark.logo) ? h(mark.logo as unknown as "svg", props) : mark.logo
    return h("span", { className: "starci-step-logo", style: mark.color === undefined ? undefined : { color: mark.color } }, drawn)
}

const MarkContext = createContext<StepMark | undefined>(undefined)
/** The logo as an icon source, one component for every mark, so a new render of the step never mounts its picture again. */
const MarkGlyph = (props: SVGProps<SVGSVGElement>): ReactElement => h("span", { className: "starci-step-mark" }, drawingOf(useContext(MarkContext), props))

/** A tile that wears a mark: `tile` draws it with the mark's logo as its source, or with none (undefined) when the mark holds no logo. */
export const markedTile = (mark: StepMark | undefined, tile: (logo: IconSource | undefined) => ReactElement): ReactElement => {
    const hasLogo = drawingOf(mark, {}) !== undefined
    return h(MarkContext.Provider, { value: hasLogo ? mark : undefined }, tile(hasLogo ? (MarkGlyph as IconSource) : undefined))
}

/** A step's 40 tile: its provider's logo, else its glyph in the ink of the words, on the plate of where the run is (neutral while no run is at it). */
export const stepTile = (glyph: IconSource, mark: StepMark | undefined, activity: TileActivity | undefined): ReactElement =>
    activity === undefined
        ? markedTile(drawingOf(mark, {}) === undefined ? { logo: glyph, color: "var(--foreground)" } : mark, (logo) => h(IconTile, { source: logo ?? glyph, tone: "neutral" }))
        : markedTile(mark, (logo) => h(IconTile, { source: logo ?? glyph, activity }))

const stay = (event: { stopPropagation: () => void }): void => event.stopPropagation()

/** The people at the end of a step's row, or null with nobody. Their press stays theirs: it never presses the step or drags the canvas. */
export const stepPeople = ({ people, peopleLabel = "", morePeopleLabel }: StepGiven): ReactElement | null => {
    if (people === undefined) return null
    if ("placeholder" in people)
        return h("span", { className: "starci-step-nobody", role: "img", "aria-label": people.placeholder, title: people.placeholder }, h(HeroUser, { "aria-hidden": true, className: "starci-step-nobody-glyph" }))
    if (people.length === 0) return null
    return h(
        "span",
        { className: "starci-step-people nodrag nopan", onPointerDown: stay, onClick: stay, onKeyDown: stay },
        h(AvatarGroup, {
            label: peopleLabel,
            listTitle: peopleLabel,
            size: "sm",
            faces: STEP_ROW.face.most,
            overflowLabel: morePeopleLabel ?? ((hidden: number): string => `+${String(hidden)}`),
            items: people.map((person) => ({ id: person.id, name: person.name, seed: person.id, ...(person.src === undefined ? {} : { src: person.src }), ...(person.line === undefined ? {} : { line: person.line }) })),
        }),
    )
}
