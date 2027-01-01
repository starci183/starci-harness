// The module the builder writes for each app: its pages and layouts, each loaded only when a shape draws it, its provider stack and its words.
declare module "virtual:starci-gallery/app" {
    import type { ComponentType, ReactNode } from "react"
    type Load = () => Promise<{ readonly default: (props: Readonly<Record<string, unknown>>) => ReactNode }>
    export const pages: Readonly<Record<string, Load>>
    export const layouts: Readonly<Record<string, Load>>
    export const Providers: ComponentType<{ readonly locale: string; readonly messages: Record<string, unknown>; readonly timeZone: string; readonly children: ReactNode }>
    export const messages: Record<string, unknown>
    /** Where the public files of the app lie that the site's root lacks or holds of another app, and their addresses. */
    export const publicBase: string
    export const movedFiles: readonly string[]
    export const locale: string
    export const timeZone: string
}
