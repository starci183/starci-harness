import type { ReactNode } from "react"

export type FragmentBox = "fill"

export type FragmentProps = {
    /** The app's own markup, code and libraries. Rendered as they are unless `box="fill"` requests a fill-container region box. */
    readonly children?: ReactNode
    /**
     * Why no Grammar component fits, in a few words ("external: ChatGPT" for another company's product, "own: seat map" for the one thing only this page has). Required: Fragment is a last resort,
     * and the reason is the audit trail. With no element there is nothing to stamp: it serves the lint and the inventory.
     */
    readonly reason: string
    /**
     * Optional region box: omit for no wrapper element (like React's Fragment), or pass `"fill"` when the external
     * region must fill its host slot (`inline-size: 100%; block-size: 100%; min-width: 0`) in Grammar's own common layer.
     */
    readonly box?: FragmentBox
}

/**
 * Use when a region shows another company's product or embeds an engine the Grammar lacks; not when a Grammar component expresses it, charts, graphs, maps, video and long markdown included.
 *
 * The sanctioned escape hatch: a region where anything goes, like React's Fragment it renders no wrapper element by default,
 * only its children. When `box="fill"` is passed, it renders a plain fill-container box in Grammar's own common layer with no
 * paint, inset or radius, so external regions fill their host slot without apps opening `@layer starci-grammar-common`.
 * Inside it the app writes any markup and any class name for external product depictions, the rest of the page still follows
 * the Grammar, and every use is listed by the Fragment inventory (`starci-fragment-inventory`). A file that also needs React's
 * Fragment imports this one as `import { Fragment as GrammarFragment } from "@starci/grammar"`.
 */
export const Fragment = ({ children, box }: FragmentProps) =>
    box === "fill" ? (
        <div
            className="starci-core-fragment-box"
            data-component="Fragment"
            data-tier="frame"
            data-grammar-fragment-box="fill"
        >
            {children}
        </div>
    ) : (
        <>{children}</>
    )
