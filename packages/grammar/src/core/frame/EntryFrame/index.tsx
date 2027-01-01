import type { ReactNode } from "react"
import { GroundScope } from "../../groundContext.js"

/** What every entry task holds, whatever its layout. */
type EntryFrameBase = {
    /** The accessible name of the page's main task. */
    readonly label: string
    /** Supporting navigation below the form. Centred it stands 32 under the form, in the middle of the window with it: the `LanguageChoice`, the legal links. */
    readonly footer: ReactNode
    /** The entry form or its outcome, held at the same centered measure in every state. */
    readonly children: ReactNode
}

/** `split` (the default): a desktop context pane with the app's artwork and intro beside the form pane. */
type SplitEntryFrame = EntryFrameBase & {
    readonly layout?: "split"
    /** The brand identity: above the form on a narrow screen, where the artwork is not drawn. */
    readonly identity: ReactNode
    /** Entry settings such as a language chooser; at the trailing top edge. */
    readonly tools: ReactNode
    /** App-owned artwork, including its decorative crop and any identity drawn over it. */
    readonly artwork: ReactNode
    /** The contextual headline and supporting copy below the artwork. */
    readonly intro: ReactNode
}

/** `centred`: no context pane; the form and the footer 32 under it in the middle of the window. The mark and the title are an `EntryHead` in the form. */
type CentredEntryFrame = EntryFrameBase & {
    readonly layout: "centred"
    readonly identity?: never
    /** Entry settings at the trailing end of the top. Left out, there is no top bar and no room is kept for one. */
    readonly tools?: ReactNode
    readonly artwork?: never
    readonly intro?: never
}

/** One entry task: split beside contextual artwork, or centred alone. */
export type EntryFrameProps = SplitEntryFrame | CentredEntryFrame

const isNothing = (node: ReactNode): boolean => node === undefined || node === null || node === false

/** The task pane of a centred entry: the tools, the centred form, the footer. */
const CentredTask = ({ tools, footer, children }: Pick<CentredEntryFrame, "tools" | "footer" | "children">) => (
    <div className="starci-core-entry-task" data-grammar-entry-task="true">
        {isNothing(tools) ? null : (
            <div className="starci-core-entry-bar" data-grammar-entry-bar="true">
                <div className="starci-core-entry-bar-tools" data-grammar-entry-tools="true"><GroundScope value={{ kind: "band" }}>{tools}</GroundScope></div>
            </div>
        )}
        <div className="starci-core-entry-center">
            <div className="starci-core-entry-form" data-grammar-entry-form="true">{children}</div>
        </div>
        {isNothing(footer) ? null : <div className="starci-core-entry-footer" data-grammar-entry-footer="true">{footer}</div>}
    </div>
)

/**
 * Use when the whole page is one step of the way into an app, with no app chrome round it; not for a task of a signed-in reader: `WorkspaceShell`.
 *
 * A full-height entry task: a desktop context pane beside one bounded form, or the form centred alone. A sign-in or a sign-up is centred and stands straight
 * on the ground, with no card: the children of the form are, in this order, `EntryHead`, an `Alert` when something failed, the `Form`, `SocialSignIn`, the links.
 * The form column spaces them, 32 under the head and 16 between the rest, so they need no `Stack`. In Core it is 360 wide. The form
 * and the footer 32 under it stand in the middle of the window as one block, and a block taller than the window starts at its top. A `SurfaceCard` in it stands 424 wide, edge to edge on a phone.
 */
export const EntryFrame = (props: EntryFrameProps) => (
    <main
        aria-label={props.label}
        className="starci-core-entry-frame"
        data-component="EntryFrame"
        data-tier="frame"
        data-grammar-entry-layout={props.layout === "centred" ? "centred" : "split"}
    >
        {props.layout === "centred" ? (
            <CentredTask tools={props.tools} footer={props.footer}>
                {props.children}
            </CentredTask>
        ) : (
            <>
                <div className="starci-core-entry-context" data-grammar-entry-context="true">
                    <div className="starci-core-entry-artwork" data-grammar-entry-artwork="true">{props.artwork}</div>
                    <div className="starci-core-entry-intro" data-grammar-entry-intro="true">{props.intro}</div>
                </div>
                <div className="starci-core-entry-task" data-grammar-entry-task="true">
                    <div className="starci-core-entry-tools" data-grammar-entry-tools="true"><GroundScope value={{ kind: "band" }}>{props.tools}</GroundScope></div>
                    <div className="starci-core-entry-center">
                        <div className="starci-core-entry-identity" data-grammar-entry-identity="true">{props.identity}</div>
                        <div className="starci-core-entry-form" data-grammar-entry-form="true">{props.children}</div>
                    </div>
                    <div className="starci-core-entry-footer" data-grammar-entry-footer="true">{props.footer}</div>
                </div>
            </>
        )}
    </main>
)
