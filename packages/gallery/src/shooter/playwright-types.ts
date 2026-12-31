// Structural Playwright types of the pictures of a draft so the package declares no browser dependency.

export interface PlaywrightPage {
    url(): string
    goto(url: string, options?: { readonly waitUntil?: "load" | "domcontentloaded" | "networkidle" | "commit"; readonly timeout?: number }): Promise<unknown>
    waitForTimeout(timeout: number): Promise<void>
    waitForFunction(fn: () => unknown, arg?: unknown, options?: { readonly timeout?: number }): Promise<unknown>
    evaluate<R>(fn: string | (() => R | Promise<R>)): Promise<R>
    evaluate<R, A>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<R>
    setViewportSize(size: { readonly width: number; readonly height: number }): Promise<void>
    screenshot(options: { readonly path?: string; readonly animations?: "disabled" | "allow"; readonly fullPage?: boolean; readonly omitBackground?: boolean; readonly style?: string; readonly clip?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }; readonly timeout?: number }): Promise<Buffer>
    on(event: "pageerror", listener: (error: Error) => void): void
    on(event: "requestfailed", listener: (request: { url(): string; failure(): { readonly errorText: string } | null }) => void): void
    on(event: "response", listener: (response: { status(): number; url(): string }) => void): void
    on(event: "console", listener: (message: { type(): string; text(): string }) => void): void
}

export interface PlaywrightContext {
    newPage(): Promise<PlaywrightPage>
    close(): Promise<void>
}

export interface PlaywrightBrowser {
    newContext(options?: {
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
