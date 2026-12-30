import type { ReactElement } from "react"
import type { Metadata } from "next"
import { Page } from "@starci/grammar/common"
import { getTranslations } from "next-intl/server"
import { EmailDoorForm } from "@/components/blocks/EmailDoorForm"

/** The document title of the reset page. */
export const appResetMetadata = async (): Promise<Metadata> => {
    const t = await getTranslations("app.emailAuth.reset")
    return { title: t("title") }
}

interface ResetSearchParams {
    readonly token?: string | readonly string[]
}

/** The query of the page: the link of the mail carries its token there. */
type AppResetPageProps = { readonly searchParams: Promise<ResetSearchParams> }

/** The reset door of the sign-in, drawn as one Grammar Page (`fe-route-page-outside-page`). */
export const AppResetPage = async (props: AppResetPageProps): Promise<ReactElement> => {
    const { token } = await props.searchParams
    const t = await getTranslations("app.emailAuth.reset")
    return (
        <Page header={{ title: t("title"), breadcrumbs: "root" }} measure="reading">
            <EmailDoorForm door="reset" token={typeof token === "string" ? token : token?.[0]} />
        </Page>
    )
}
