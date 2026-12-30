import { ErrorNotice } from "@/components/composites/ErrorNotice"
import { APP_ROUTES } from "@/modules/routes"

/** Resolved words rendered by the locale error page. */
export interface AppErrorPageContent {
    readonly title: string
    readonly description: string
    readonly homeLabel: string
    readonly retryLabel: string
}

/** Actions emitted by the locale error page. */
export interface AppErrorPageActions {
    readonly retry: () => void
}

/** Props for {@link AppErrorPageBase}. */
export type AppErrorPageBaseProps = {
    /** The words the failure shows, already resolved. */
    readonly props: AppErrorPageContent
    /** What the surface reports upward. */
    readonly on: AppErrorPageActions
}

/** Draw the failure of the locale segment inside the frame that still stands: the icon of its reason, the retry and the way home. */
export const AppErrorPageBase = (props: AppErrorPageBaseProps) => (
    <ErrorNotice {...props.props} homeHref={APP_ROUTES.home} onRetry={props.on.retry} />
)
