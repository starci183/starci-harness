import { Inter } from "next/font/google"

/** The one typeface of the app, fetched at build and served from its own origin; no other file names a font family. */
const brandFont = Inter({ subsets: ["latin", "vietnamese"], variable: "--font-sans", display: "swap" })

/** The class of `<body>`: it defines `--font-sans`, which the Grammar reads, and sets the family that pages and overlays inherit. */
export const brandFontClass: string = `${brandFont.variable} ${brandFont.className}`
