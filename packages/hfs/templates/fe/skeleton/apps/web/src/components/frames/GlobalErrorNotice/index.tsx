import { GrammarRoot } from "@starci/grammar/common"
import { ErrorNotice } from "@/components/composites/ErrorNotice"
import { bodyClassName } from "./classNames"

interface GlobalErrorWords {
    readonly title: string
    readonly description: string
    readonly home: string
    readonly retry: string
}

/** The document language, the words of the failure, its way home and its retry. */
type GlobalErrorNoticeProps = {
    readonly lang: string
    /** The class of `<body>` that carries the brand typeface, as the root layout sets it. */
    readonly fontClass: string
    /** The catalog's words of the failure: the title, the description, the way home and the retry. */
    readonly words: GlobalErrorWords
    /** Re-render the whole app. */
    readonly onRetry: () => void
    /** Where the statics are served from (statics/ at the repository root, mirrored to object storage). */
    readonly staticsBaseUrl?: string
}

/**
 * The last-resort failure: the whole document, drawn here because this boundary replaces the layout that would have drawn it. The page inside it is the
 * app's one error page, `ErrorNotice` (`fe-state-page-not-shared`), told that the frame is gone: only here it wears the server-error picture.
 */
export const GlobalErrorNotice = (props: GlobalErrorNoticeProps) => (
    <html lang={props.lang}>
        <body className={bodyClassName(props.fontClass)}>
            <GrammarRoot>
                <ErrorNotice
                    isFrameGone
                    title={props.words.title}
                    description={props.words.description}
                    homeLabel={props.words.home}
                    homeHref="/"
                    retryLabel={props.words.retry}
                    onRetry={props.onRetry}
                    {...(props.staticsBaseUrl === undefined ? {} : { staticsBaseUrl: props.staticsBaseUrl })}
                />
            </GrammarRoot>
        </body>
    </html>
)
