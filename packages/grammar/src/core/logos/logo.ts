/** One logo as its owner drew it: plain data, so a server component may hand it to a client one. */
export type Logo<Name extends string = LogoName> = {
    readonly name: Name
    readonly label: string
    readonly path: string
    /** The mark's own colour, a `--grammar-*` token. With neither this nor `hex` the mark takes the ink of the words beside it, so it reads in light and dark. */
    readonly color?: string
    /** The brand's colour as published, six hex digits: the mark's colour, and what a diagram judges against its own chip. */
    readonly hex?: string
    /** The published colour is too dark for a dark ground: beside words the mark takes their ink. */
    readonly isBlack?: boolean
    /** The other paths of a mark of several colours. */
    readonly more?: ReadonlyArray<{ readonly path: string; readonly color: string }>
    /** The mark runs through several colours from its top to its foot: where each stands, 0 to 1. */
    readonly fade?: ReadonlyArray<{ readonly at: number; readonly hex: string }>
    /** Soft patches of colour inside the mark, in the order they are laid: each a blurred path, cut to the mark's own. */
    readonly glows?: ReadonlyArray<{ readonly path: string; readonly hex: string; readonly blur: number }>
    /** Default `0 0 24 24`. */
    readonly viewBox?: string
}

/** The logos every page carries: named by a word. */
export type CoreLogoName = keyof typeof import("./coreLogos.js").CORE_LOGOS

/** Every logo the Grammar draws. The set is closed: a logo is added to its file here, never handed in as a picture by an app. */
export type LogoName = CoreLogoName | keyof typeof import("./agentLogos.js").AGENT_LOGOS | keyof typeof import("./channelLogos.js").CHANNEL_LOGOS | keyof typeof import("./techLogos.js").TECH_LOGOS

/** What an option takes: the name of a core logo, or any other logo's constant (`logo: redisLogo`), so its weight comes only to the page that names it. */
export type LogoSource = CoreLogoName | Logo
