"use client"

import type { ReactNode } from "react"
import type { PageFill, PageMinHeight } from "./index.js"
import { useFillMeasure } from "../../fillMeasure.js"

type FillBoxProps = { readonly minHeight: PageMinHeight; readonly fill: PageFill; readonly children: ReactNode; readonly id?: string; readonly role?: string; readonly "aria-label"?: string }

/** The fill box of a page that fills its parent (`fill="container"`): CSS gives it the parent's height, so nothing is measured and no window listener is added. */
const ContainerFillBox = ({ minHeight, children, ...panel }: Omit<FillBoxProps, "fill">) => (
    <div className="starci-core-page-body starci-core-page-fill" data-grammar-page-body="true" data-grammar-fill-min={minHeight} data-grammar-fill-scope="container" {...panel}>
        {children}
    </div>
)

const ViewportFillBox = ({ minHeight, children, ...panel }: Omit<FillBoxProps, "fill">) => {
    const fillRef = useFillMeasure()
    return (
        <div
            ref={fillRef}
            className="starci-core-page-body starci-core-page-fill"
            data-grammar-page-body="true"
            data-grammar-fill-min={minHeight}
            {...panel}
        >
            {children}
        </div>
    )
}

/**
 * The measured fill box of `Page chrome="bleed"` and `chrome="panes"`: it holds the page's body at the viewport height left
 * below the band, less any Grammar bottom chrome (`fill="viewport"`), or at the height of the page's parent (`fill="container"`, `PageFill`). It is the client part of Page, so a Page rendered by a server component
 * never calls the measuring hook.
 */
export const FillBox = ({ fill, ...rest }: FillBoxProps) => (fill === "container" ? <ContainerFillBox {...rest} /> : <ViewportFillBox {...rest} />)
