import type { ReactNode } from "react"
import { Link, TopBar, WorkspaceShell, type TopBarFit } from "@starci/grammar/common"

/** What the app chrome hands the shell. */
type SiteShellProps = {
    readonly brand: string
    readonly homeHref: string
    /** The bar's links and actions (`TopBar fit`): what does not fit the row moves into the menu. */
    readonly fit?: TopBarFit
    readonly children: ReactNode
}

/** The app chrome: wordmark header and routed body. It stands inside the client providers, whose Grammar root routes its links. */
export const SiteShell = (props: SiteShellProps) => (
    <WorkspaceShell
        viewport="flow"
        primaryLabel={props.brand}
        header={
            <TopBar
                brand={<Link href={props.homeHref}>{props.brand}</Link>}
                {...(props.fit === undefined ? {} : { fit: props.fit })}
            />
        }
        primary={props.children}
    />
)
