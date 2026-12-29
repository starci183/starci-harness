import { SetContextLink } from "@apollo/client/link/context"

/** The active layout owns the language, including the locale served without a prefix. */
export const createLocaleLink = (): SetContextLink =>
    new SetContextLink((context) => {
        const previous: unknown = context.headers
        const headers = typeof previous === "object" && previous !== null ? previous : {}
        return { headers: { ...headers, "Accept-Language": document.documentElement.lang } }
    })
