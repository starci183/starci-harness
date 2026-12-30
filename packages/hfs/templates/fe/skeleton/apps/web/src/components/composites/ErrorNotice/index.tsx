import { EmptyNotice, StaticsProvider } from "@starci/grammar/common"

/** The words of a failure, its way home and its retry, and how much of the app is gone. */
type ErrorNoticeProps = {
    readonly title: string
    readonly description: string
    readonly homeLabel: string
    readonly homeHref: string
    readonly retryLabel: string
    /** Re-render the segment that failed. */
    readonly onRetry: () => void
    /** The whole app is gone, its frame too (`global-error`): the one failure that wears a picture. Without it one page failed and the frame round it stands. */
    readonly isFrameGone?: boolean
    /** Where the statics are served from (statics/ at the repository root, mirrored to object storage). */
    readonly staticsBaseUrl?: string
}

/** The app's one error page: a page that failed inside the standing frame wears the icon of its reason, the last failure of the whole app the server-error picture. */
export const ErrorNotice = (props: ErrorNoticeProps) =>
    props.isFrameGone === true ? (
        <StaticsProvider baseUrl={props.staticsBaseUrl ?? "/statics"}>
            <EmptyNotice
                scope="page"
                message={props.title}
                description={props.description}
                media={{
                    systemPage: "server-error",
                    illustration: { staticsKey: "illustrations/errors/server-error.webp" },
                }}
                actionLabel={props.homeLabel}
                actionHref={props.homeHref}
                secondary={{ label: props.retryLabel, onPress: props.onRetry }}
            />
        </StaticsProvider>
    ) : (
        <EmptyNotice
            scope="page"
            isError
            reason="failed"
            message={props.title}
            description={props.description}
            actionLabel={props.retryLabel}
            onAction={props.onRetry}
            secondary={{ label: props.homeLabel, href: props.homeHref }}
        />
    )
