"use client"

import { useStanding } from "../../standingContext.js"
import { markdownArticleClassName } from "./classNames.js"
import type { MarkdownArticleProps } from "./index.js"

/** The article's own element. In a bubble's body it says so, and its sheet draws a table as rows on the talk's ground (contexts/grammar/core/look/chat.message). */
export const ArticleRoot = (props: MarkdownArticleProps) => {
    const { bubble } = useStanding()
    return (
        <div
            aria-label={props.ariaLabel}
            className={markdownArticleClassName}
            data-grammar-markdown-measure={props.measure ?? "reading"}
            data-grammar-markdown-kind={props.kind ?? "note"}
            data-component="MarkdownArticle"
            data-tier="frame"
            {...(bubble?.inBody === true ? { "data-grammar-in-bubble": "true" } : {})}
        >
            {props.children}
        </div>
    )
}
