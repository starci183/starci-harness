import { {{grammarImports}} } from "@starci/grammar/common"
{{blockImports}}
{{tabsDeclaration}}/** Copy and loading state rendered by {{Name}}. */
export interface {{Name}}Content {
    readonly title: string
    readonly breadcrumbLabel: string
    readonly homeLabel: string
    readonly homeHref: string
{{emptyMember}}{{tabsMember}}    /** True for the route's loading view: the same page, its header resting in its own boxes (contexts/ui/state/loading-and-failed.yaml). */
    readonly isLoading: boolean
}

/** The copy of {{Name}} and whether its subject is still unresolved, supplied by the page owner. */
export interface {{Name}}BaseProps {
    readonly props: {{Name}}Content
}

/**
 * Draws {{Name}} as one Grammar Page (`fe-route-page-outside-page`): the header band carries the trail and the heading, and page commands go to
 * `header.actions`, page views to `header.tabs` (`fe-page-tabs-outside-header`); the body composes the page's blocks, each owning its own data and loading.
 */
export const {{Name}}Base = (props: {{Name}}BaseProps) => (
    <Page
        header={{
            title: props.props.title,
            breadcrumbs: {
                label: props.props.breadcrumbLabel,
                items: [
                    { id: "home", label: props.props.homeLabel, href: props.props.homeHref },
                    { id: "{{routeId}}", label: props.props.title },
                ],
            },
{{tabsHeader}}        }}
        isLoading={props.props.isLoading}
    >
{{body}}
    </Page>
)
