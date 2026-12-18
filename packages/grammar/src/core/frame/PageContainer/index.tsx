import { cn } from "@heroui/react"
import type { AriaAttributes, AriaRole, ReactNode } from "react"

export type PageContainerProps = AriaAttributes & {
    readonly children?: ReactNode
    readonly id?: string
    readonly role?: AriaRole
    readonly lang?: string
    readonly dir?: "ltr" | "rtl" | "auto"
    readonly "data-testid"?: string
    readonly measure?: "reading" | "narrow" | "product" | "full"
}

/** Centred responsive page inset using the packaged StarCi measure scale; inside the page header band too, so the band's content and the body share one start edge. */
/** What Page and PageHeader pass when they draw the container inside their own anatomy. */
export type PageContainerPartProps = PageContainerProps & {
    readonly className?: string | undefined
    /** Additional rule ids a composing branch already knows apply to this same element. */
    readonly "data-contract"?: string | undefined
    readonly "data-grammar-page-body"?: string | undefined
}

/** Centred responsive page inset using the packaged StarCi measure scale; inside the page header band too, so the band's content and the body share one start edge. */
export const PageContainerPart = ({
    className,
    measure = "product",
    "data-contract": composedContract,
    "data-grammar-page-body": pageBody,
    ...rest
}: PageContainerPartProps) => (
    <div
        {...rest}
        className={cn("starci-core-page-container", className)}
        data-contract={["MARGIN-AUTO", "MEASURE-1", composedContract].filter(Boolean).join(" ")}
        data-grammar-page-body={pageBody}
        data-grammar-page-measure={measure}
        data-component="PageContainer"
        data-tier="frame"
    />
)

/** Centred responsive page inset using the packaged StarCi measure scale; inside the page header band too, so the band's content and the body share one start edge. */
export const PageContainer = (props: PageContainerProps) => <PageContainerPart {...props} />
