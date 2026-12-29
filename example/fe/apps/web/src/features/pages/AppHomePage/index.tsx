import type { ReactElement } from "react"
import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"
import { AppGuideOverlay } from "@/features/overlays/AppGuideOverlay"
import { TaskDeleteOverlay } from "@/features/overlays/TaskDeleteOverlay"
import { TaskEditorOverlay } from "@/features/overlays/TaskEditorOverlay"
import { APP_ROUTES } from "@/modules/routes"
import { AppHomePageBase } from "./component"

/** The document title of the home page. */
export const appHomeMetadata = async (): Promise<Metadata> => {
    const t = await getTranslations("app.home")
    return { title: t("title") }
}

/** The front door (the session is client-side, drawn by the blocks the page composes). */
export const AppHomePage = async (): Promise<ReactElement> => {
    const t = await getTranslations("app.home")
    return (
        <>
            <AppHomePageBase
                props={{
                    title: t("title"),
                    signupLabel: t("signup"),
                    signupHref: APP_ROUTES.signup,
                    forgotLabel: t("forgot"),
                    forgotHref: APP_ROUTES.forgot,
                }}
            />
            <AppGuideOverlay />
            <TaskEditorOverlay />
            <TaskDeleteOverlay />
        </>
    )
}
