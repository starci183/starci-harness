import { Alert, Page } from "@starci/grammar/common"

/** Resolved failure copy rendered by the {{route}} error page. */
export interface {{ErrorName}}Content {
    readonly title: string
    readonly message: string
    readonly retryLabel: string
}

/** Actions emitted by the {{route}} error page. */
export interface {{ErrorName}}Actions {
    readonly retry: () => void
}

/** The copy of the {{route}} route's failure and the retry its boundary hands over. */
export interface {{ErrorName}}BaseProps {
    readonly props: {{ErrorName}}Content
    readonly on: {{ErrorName}}Actions
}

/** A failed {{route}} route keeps its page and puts one negative Alert where the first region would be (contexts/ui/state/loading-and-failed.yaml). */
export const {{ErrorName}}Base = (props: {{ErrorName}}BaseProps) => (
    <Page header={{ title: props.props.title }}>
        <Alert title={props.props.message} tone="negative" action={{ label: props.props.retryLabel, onAction: props.on.retry }} />
    </Page>
)
