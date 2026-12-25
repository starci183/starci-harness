/** What the web side of an app is watched with; the values come from its `modules/config`. */
export interface BrowserMonitorConfig {
    readonly app: string
    /** Which web of the app: `landing`, `web`, `admin`. */
    readonly web: string
    readonly env: string
    readonly version: string
    readonly commit: string
    /** The project of the tracker; absent: no error is sent and its code is never loaded. */
    readonly dsn?: string | undefined
    /** Where the web vitals go and the route templates they are filed under; absent: none are measured. */
    readonly vitals?: { readonly url: string; readonly pages: readonly string[] } | undefined
}

/** The settings, or what reads them once the page has them. */
export type BrowserConfigSource = BrowserMonitorConfig | (() => BrowserMonitorConfig | undefined)

/** What a fault the page caught itself is reported with. */
export interface BrowserReport {
    /** A name of the code, as `workflow.page-failed`; never a sentence. */
    readonly event: string
    /** The `x-request-id` of the answer that failed. */
    readonly correlationId?: string | undefined
}
