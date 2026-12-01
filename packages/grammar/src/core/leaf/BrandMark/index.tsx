import type { NoChildren } from "../../tier.js"

/** The identity providers whose logo Grammar draws (the ones a deployment signs in with). */
export type BrandMarkName = "google" | "github"

export type BrandMarkProps = NoChildren & {
    /** Which provider's logo. */
    readonly name: BrandMarkName
}

/** GitHub's mark (simple-icons 16.38.1, CC0): one path, painted in the ink of the words beside it so it reads in light and dark. */
const GITHUB_PATH =
    "M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"

/**
 * LEAF - `BrandMark`: the logo of an identity provider, drawn at the control icon size (16, `--grammar-icon-control`), Grammar's own SVG with no network fetch.
 * A brand mark is a LOGO, not a UI icon: the outline-only rule (ICONS-OUTLINE) governs icons, and a logo keeps the shape its owner drew. Google's "G" is
 * the official four-colour mark (the colours are the `--grammar-brand-google-*` tokens of ramps.css); GitHub's mark is monochrome and follows the foreground
 * (`currentColor`), so it reads in light and dark. The mark is decorative: the words beside it (the button's label) name the provider. It is drawn by the
 * `Button` through `startBrand`, never placed by hand. The marks belong to their owners and are drawn only to name the provider.
 * Contract: A11Y-2 (hidden from a screen reader).
 */
export const BrandMark = ({ name }: BrandMarkProps) =>
    name === "google" ? (
        <svg className="starci-core-brand-mark" data-component="BrandMark" data-grammar-brand-mark="google" data-tier="leaf" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
            <path className="starci-core-brand-google-blue" d="M17.64 9.2045c0-.6381-.0573-1.2518-.1636-1.8409H9v3.4814h4.8436c-.2086 1.125-.8427 2.0782-1.7959 2.7164v2.2581h2.9087c1.7018-1.5668 2.6836-3.874 2.6836-6.615z" />
            <path className="starci-core-brand-google-green" d="M9 18c2.43 0 4.4673-.806 5.9564-2.1805l-2.9087-2.2581c-.8059.54-1.8368.859-3.0477.859-2.344 0-4.3282-1.5831-5.036-3.7104H.9574v2.3318C2.4382 15.9832 5.4818 18 9 18z" />
            <path className="starci-core-brand-google-yellow" d="M3.964 10.71c-.18-.54-.2822-1.1168-.2822-1.71s.1023-1.17.2823-1.71V4.9582H.9573A8.9965 8.9965 0 0 0 0 9c0 1.4523.3477 2.8268.9573 4.0418L3.964 10.71z" />
            <path className="starci-core-brand-google-red" d="M9 3.5795c1.3214 0 2.5077.4541 3.4405 1.346l2.5813-2.5814C13.4632.8918 11.426 0 9 0 5.4818 0 2.4382 2.0168.9573 4.9582L3.964 7.29C4.6718 5.1627 6.6559 3.5795 9 3.5795z" />
        </svg>
    ) : (
        <svg className="starci-core-brand-mark" data-component="BrandMark" data-grammar-brand-mark="github" data-tier="leaf" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
            <path d={GITHUB_PATH} />
        </svg>
    )
