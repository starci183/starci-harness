import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"
import type { ComponentType, ReactElement, ReactNode } from "react"
import { SiteShell } from "@/components/frames/SiteShell"
import { brandFontClass } from "@/modules/brand"
import { siteUrl } from "@/modules/config"
import { APP_ROUTES } from "@/modules/routes"

/** What the client providers are told by the locale segment. */
interface ProviderSettings {
    readonly locale: string
    readonly messages: Record<string, unknown>
    readonly timeZone: string
}

/** What the client providers take: their settings and what they stand around. */
type ProvidersTake = ProviderSettings & { readonly children: ReactNode }

type AppLayoutProps = {
    readonly locale: string
    readonly content: ReactNode
    /** Puts the client providers around the chrome: its links go through the Grammar root that stands in them. */
    readonly provide: ComponentType<ProvidersTake>
    readonly settings: ProviderSettings
}

/** The document title and absolute metadata base for the requested locale. */
export const appLayoutMetadata = async (locale: string): Promise<Metadata> => {
    const t = await getTranslations({ locale, namespace: "app" })
    return { title: t("title"), metadataBase: new URL(siteUrl()) }
}

/** The document of one locale: the client providers, and in them the server-resolved app chrome around the routed body. */
export const AppLayout = async (props: AppLayoutProps): Promise<ReactElement> => {
    const t = await getTranslations("app.shell")
    const Provide = props.provide
    return (
        <html lang={props.locale}>
            <body className={brandFontClass}>
                <Provide {...props.settings}>
                    <SiteShell brand={t("brand")} homeHref={APP_ROUTES.home}>
                        {props.content}
                    </SiteShell>
                </Provide>
            </body>
        </html>
    )
}
