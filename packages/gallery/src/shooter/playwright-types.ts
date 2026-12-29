// Structural Playwright types for @starci/gallery/shooter so the package declares no browser dependency.

export interface PlaywrightCookie {
    readonly name: string
    readonly value: string
    readonly domain?: string
    readonly path?: string
    readonly expires?: number
    readonly httpOnly?: boolean
    readonly secure?: boolean
    readonly sameSite?: "Strict" | "Lax" | "None"
}

export interface PlaywrightOriginStorage {
    readonly origin: string
    readonly localStorage: readonly { readonly name: string; readonly value: string }[]
}

export interface PlaywrightStorageState {
    readonly cookies: readonly PlaywrightCookie[]
    readonly origins?: readonly PlaywrightOriginStorage[]
}

export interface PlaywrightRequest {
    url(): string
    method(): string
    headers(): Record<string, string>
    allHeaders(): Promise<Record<string, string>>
    postDataJSON(): unknown
}

export interface PlaywrightResponse {
    status(): number
    url(): string
    json(): Promise<unknown>
}

export interface PlaywrightRoute {
    request(): PlaywrightRequest
    continue(): Promise<void>
    abort(errorCode?: string): Promise<void>
    fetch(options?: { readonly url?: string; readonly headers?: Record<string, string> }): Promise<PlaywrightResponse>
    fulfill(options: {
        readonly status?: number
        readonly contentType?: string
        readonly headers?: Record<string, string>
        readonly body?: string | Buffer
        readonly response?: PlaywrightResponse
    }): Promise<void>
}

export interface PlaywrightWebSocketRoute {
    url(): string
    send(message: string | Buffer): void
    close(): Promise<void>
    onMessage(handler: (message: string | Buffer) => void): void
    onClose(handler: () => void): void
}

export interface PlaywrightPage {
    url(): string
    goto(url: string, options?: { readonly waitUntil?: "load" | "domcontentloaded" | "networkidle" | "commit"; readonly timeout?: number }): Promise<unknown>
    waitForLoadState(state?: "load" | "domcontentloaded" | "networkidle", options?: { readonly timeout?: number }): Promise<void>
    waitForSelector(selector: string, options?: { readonly timeout?: number }): Promise<unknown>
    waitForTimeout(timeout: number): Promise<void>
    waitForFunction(fn: () => unknown, arg?: unknown, options?: { readonly timeout?: number }): Promise<unknown>
    evaluate<R>(fn: string | (() => R | Promise<R>)): Promise<R>
    evaluate<R, A>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<R>
    click(selector: string, options?: { readonly timeout?: number }): Promise<void>
    fill(selector: string, value: string, options?: { readonly timeout?: number }): Promise<void>
    readonly keyboard: {
        press(key: string): Promise<void>
    }
    addStyleTag(options: { readonly content: string }): Promise<unknown>
    setViewportSize(size: { readonly width: number; readonly height: number }): Promise<void>
    screenshot(options: { readonly path?: string; readonly animations?: "disabled" | "allow"; readonly fullPage?: boolean; readonly omitBackground?: boolean; readonly style?: string; readonly clip?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }; readonly timeout?: number }): Promise<Buffer>
    on(event: "pageerror", listener: (error: Error) => void): void
    on(event: "requestfailed", listener: (request: { url(): string; failure(): { readonly errorText: string } | null }) => void): void
    on(event: "response", listener: (response: { status(): number; url(): string }) => void): void
    on(event: "console", listener: (message: { type(): string; text(): string }) => void): void
}

export interface PlaywrightContext {
    route(url: string | RegExp | ((url: URL) => boolean), handler: (route: PlaywrightRoute) => Promise<void> | void): Promise<void>
    routeWebSocket(url: string | RegExp | ((url: URL) => boolean), handler: (socket: PlaywrightWebSocketRoute) => void): Promise<void>
    addInitScript<A>(fn: (arg: A) => void, arg: A): Promise<void>
    readonly clock: {
        setFixedTime(time: Date | string | number): Promise<void>
    }
    newPage(): Promise<PlaywrightPage>
    storageState(): Promise<PlaywrightStorageState>
    close(): Promise<void>
}

export interface PlaywrightBrowser {
    newContext(options?: {
        readonly storageState?: PlaywrightStorageState
        readonly viewport?: { readonly width: number; readonly height: number }
        readonly deviceScaleFactor?: number
        readonly locale?: string
        readonly colorScheme?: "light" | "dark" | "no-preference"
        readonly isMobile?: boolean
        readonly reducedMotion?: "reduce" | "no-preference"
    }): Promise<PlaywrightContext>
    close(): Promise<void>
}

export interface PlaywrightModule {
    readonly chromium: {
        launch(options?: { readonly executablePath?: string; readonly headless?: boolean }): Promise<PlaywrightBrowser>
    }
}
