import type { ReactElement } from "react"
import type { Metadata } from "next"
import { Page } from "@starci/grammar/common"
import { getTranslations } from "next-intl/server"
import { EmailDoorForm } from "@/components/blocks/EmailDoorForm"

/** The document title of the confirm page. */
export const appConfirmMetadata = async (): Promise<Metadata> => {
    const t = await getTranslations("app.emailAuth.confirm")
    return { title: t("title") }
}

interface ConfirmSearchParams {
    readonly token?: string | readonly string[]
}

/** The query of the page: the link of the mail carries its token there. */
type AppConfirmPageProps = { readonly searchParams: Promise<ConfirmSearchParams> }

/** The confirm door of the sign-in, drawn as one Grammar Page (`fe-route-page-outside-page`). */
export const AppConfirmPage = async (props: AppConfirmPageProps): Promise<ReactElement> => {
    const { token } = await props.searchParams
    const t = await getTranslations("app.emailAuth.confirm")
    return (
        <Page header={{ title: t("title"), breadcrumbs: "root" }} measure="reading">
            <EmailDoorForm door="confirm" token={typeof token === "string" ? token : token?.[0]} />
        </Page>
    )
}
