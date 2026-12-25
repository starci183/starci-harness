import { createI18nNavigation, type I18nNavigation } from "@starci/next-i18n/navigation"
import { i18n } from "@/modules/i18n"

/** The locale-aware router, `redirect` and path of the app; it stands here and not in modules/i18n, which the proxy loads. */
export const navigation: I18nNavigation<typeof i18n.locales, typeof i18n.localePrefix> = createI18nNavigation(i18n)

/** Every internal destination the web app links to, named once. */
export const APP_ROUTES = {
    home: "/",
    signup: "/auth/signup",
    resend: "/auth/resend",
    forgot: "/auth/forgot",
    confirm: "/auth/confirm",
    reset: "/auth/reset",
} as const
