import type { ReactElement } from "react"
import type { Metadata } from "next"
import { Page } from "@starci/grammar/common"
import { getTranslations } from "next-intl/server"
import { EmailDoorForm } from "@/components/blocks/EmailDoorForm"

/** The document title of the resend page. */
export const appResendMetadata = async (): Promise<Metadata> => {
    const t = await getTranslations("app.emailAuth.resend")
    return { title: t("title") }
}

/** The resend door of the sign-in, drawn as one Grammar Page (`fe-route-page-outside-page`). */
export const AppResendPage = async (_props: Record<string, never>): Promise<ReactElement> => {
    const t = await getTranslations("app.emailAuth.resend")
    return (
        <Page header={{ title: t("title"), breadcrumbs: "root" }} measure="reading">
            <EmailDoorForm door="resend" />
        </Page>
    )
}
