import type { ReactNode } from "react"
import { markdownArticleClassName, markdownTableFrameClassName } from "./classNames.js"

/**
 * Content kind of a Markdown document:
 * - `"note"` (default): console note, comment or inline document on the UI text step (14px body, 14px h2-h4).
 * - `"article"`: standalone long-form published article (blog post, guide, help doc) on the reading type ramp.
 */
export type MarkdownArticleKind = "note" | "article"

export type MarkdownArticleProps = {
    readonly children: ReactNode
    readonly ariaLabel?: string
    readonly measure?: "reading" | "compact"
    /** Whether the content is a short console `"note"` (default) or a long-form published `"article"`. */
    readonly kind?: MarkdownArticleKind
}

/** A line number, or an inclusive range of them (`[4, 7]`), counted from 1. */
export type CodeLineRange = number | readonly [number, number]

export const isHighlighted = (ranges: readonly CodeLineRange[] | undefined, line: number): boolean =>
    ranges?.some((range) => typeof range === "number" ? range === line : line >= range[0] && line <= range[1]) === true

/** One token of a highlighted line: its text and the CSS colour of its kind (a `var(--shiki-token-*)` the code block maps onto the code palette). */
export type CodeBlockToken = { readonly content: string; readonly color?: string; readonly fontStyle?: "italic" | "bold" }

/** One token list per line of the code, as the markdown ext's server `highlightCode` returns it. */
export type CodeLineTokens = readonly (readonly CodeBlockToken[])[]

/**
 * A line's tokens as coloured spans, or its plain text when it has none (or they do not spell the line, so a stale list never changes the code).
 * Shared by `CodeLines` and the diff rows of the lesson `CodeBlock`.
 */
export const tokenSpans = (line: readonly CodeBlockToken[] | undefined, text: string): ReactNode =>
    line === undefined || line.map((token) => token.content).join("") !== text
        ? text
        : line.map((token, index) => (
              <span
                  key={index}
                  style={{
                      ...(token.color === undefined ? {} : { color: token.color }),
                      ...(token.fontStyle === "italic" ? { fontStyle: "italic" } : token.fontStyle === "bold" ? { fontWeight: "var(--grammar-weight-medium)" } : {}),
                  }}
              >
                  {token.content}
              </span>
          ))

/**
 * Authored code as one block per line, so a line can be numbered and marked; the text copies as it was written. `start` is the number of
 * the first line (an excerpt of a file starts where the excerpt does), and `ranges` name lines by those numbers.
 */
export const CodeLines = ({ code, numbered, ranges, start = 1, tokens }: { readonly code: string; readonly numbered: boolean; readonly ranges: readonly CodeLineRange[] | undefined; readonly start?: number; readonly tokens?: CodeLineTokens }) => (
    <code data-grammar-code-lines="true" {...(numbered ? { "data-grammar-line-numbers": "true" } : {})}>
        {code.replace(/\n$/, "").split("\n").map((text, index) => (
            <span key={index} className="starci-core-code-line" data-line={start + index} {...(isHighlighted(ranges, start + index) ? { "data-grammar-line-highlighted": "true" } : {})}>{text === "" ? "\n" : tokenSpans(tokens?.[index], text)}</span>
        ))}
    </code>
)

export type MarkdownTableFrameProps = {
    readonly children: ReactNode
    /** Accessible name of the scrolling frame; with it the frame is a `role="region"`. */
    readonly label?: string
}

/** Keyboard reachability for an inline-scrolling reading frame whose content is plain text. */
const scrollFrameProps = (label: string | undefined) => ({
    tabIndex: 0,
    ...(label === undefined ? {} : { role: "region", "aria-label": label }),
})

/** Own the business-neutral reading rhythm for one semantic Markdown document. */
export const MarkdownArticle = (props: MarkdownArticleProps) => (
    <div
        aria-label={props.ariaLabel}
        className={markdownArticleClassName}
        data-grammar-markdown-measure={props.measure ?? "reading"}
        data-grammar-markdown-kind={props.kind ?? "note"}
        data-component="MarkdownArticle"
        data-tier="frame"
    >
        {props.children}
    </div>
)

/** Keep a vendor-rendered table inside the same bounded reading frame as semantic tables. */
export const MarkdownTableFrame = (props: MarkdownTableFrameProps) => (
    <div
        className={markdownTableFrameClassName}
        data-component="MarkdownTableFrame"
        data-tier="frame"
        data-contract="OVERFLOW-4"
        {...scrollFrameProps(props.label)}
    >
        {props.children}
    </div>
)
