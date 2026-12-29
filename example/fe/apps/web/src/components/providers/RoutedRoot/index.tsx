"use client"

import { GrammarRoot } from "@starci/grammar/common"
import type { ReactNode } from "react"
import { useGrammarRouting, type GrammarRouting } from "@/hooks/i18n"

/** What the root wraps: the chrome and the routed tree. */
type RoutedRootProps = { readonly children: ReactNode }

/** The Grammar root with the routing it was given. */
const renderRoot = (routing: GrammarRouting, children: ReactNode): ReactNode => (
    <GrammarRoot navigate={routing.navigate} useHref={routing.hrefOf}>
        {children}
    </GrammarRoot>
)

/**
 * The one Grammar root, with the app's router: without it a link of a component loads the whole app again. It reads the
 * locale, so it stands inside the copy context.
 */
export const RoutedRoot = (props: RoutedRootProps): ReactNode => renderRoot(useGrammarRouting(), props.children)
