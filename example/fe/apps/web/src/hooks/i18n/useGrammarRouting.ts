"use client"

import { useLocale } from "next-intl"
import { DEFAULT_LOCALE, i18n } from "@/modules/i18n"
import { navigation } from "@/modules/routes"

/** What the Grammar's root needs to navigate inside the app: the press, and the address an anchor shows. */
export interface GrammarRouting {
    /** Goes to a path of the app through the locale-aware router, without loading the document again. */
    readonly navigate: (href: string) => void
    /** The address an anchor carries: a path of the app keeps the reader's language, so a copied link and a new tab do too. */
    readonly hrefOf: (href: string) => string
}

/** A path of the app, which a locale may lead: one leading slash. An outside address, a mail link and a fragment are none. */
const isAppPath = (href: string): boolean => href.startsWith("/") && !href.startsWith("//")

/**
 * The app's router as the Grammar's root takes it (contexts/code/fe/i18n/navigation.yaml): the `href` of every component goes through it, so
 * code hands a component the plain path of modules/routes, never one with a locale in front.
 */
export const useGrammarRouting = (): GrammarRouting => {
    const router = navigation.useRouter()
    const current = useLocale()
    const locale = i18n.locales.find((each) => each === current) ?? DEFAULT_LOCALE
    return {
        navigate: (href) => router.push(href),
        hrefOf: (href) => (isAppPath(href) ? navigation.getPathname({ href, locale }) : href),
    }
}
