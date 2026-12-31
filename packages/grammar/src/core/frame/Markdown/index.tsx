"use client"

import type { Blockquote, Code as CodeNode, Definition, PhrasingContent, Root, RootContent, Text as TextNode } from "mdast"
import { useMemo, type ReactNode } from "react"
import { Badge } from "../../leaf/Badge/index.js"
import { Code } from "../../leaf/Code/index.js"
import { Image } from "../../leaf/Image/index.js"
import { Link } from "../../leaf/Link/index.js"
import { Text } from "../../leaf/Text/index.js"
import { Alert } from "../../composite/Alert/index.js"
import { CodeBlock, type CodeBlockLabels } from "../CodeBlock/index.js"
import { MarkdownArticle, MarkdownTableFrame, type MarkdownArticleKind } from "../MarkdownArticle/index.js"
import { SidenoteTerm } from "../Sidenotes/index.js"
import type { NoChildren } from "../../tier.js"
import type { PresentationState } from "../../../common/state.js"
import { CopyAction } from "./CopyAction.js"
import { parseMdast } from "./parseMdast.js"
import { isExternalUrl, isSafeImage, isSafeLink } from "../../safeUrls.js"

/** The words the rendered body speaks itself. Every one has an English default; pass them translated. */
export type MarkdownLabels = {
    /** The Copy action of a code block. */
    readonly copy?: string
    /** The Copy action after the code reached the clipboard. */
    readonly copied?: string
    /** Announced when the clipboard refused. */
    readonly copyError?: string
    /** Names the scrolling code of a fence with no language, for a screen reader, by its lines (`CodeBlock labels.lines`). */
    readonly lines?: CodeBlockLabels["lines"]
    /** Names a Mermaid diagram; a body with several diagrams numbers them ("Diagram 1"). */
    readonly diagram?: string
    /** The error title of a diagram that cannot be drawn. */
    readonly diagramError?: string
    /** Names a table's scrolling frame. */
    readonly table?: string
    /** Read for a checked task-list item. */
    readonly taskDone?: string
    /** Read for an unchecked task-list item. */
    readonly taskOpen?: string
    /** Appended (visually hidden) to an external link, e.g. "opens in a new tab". */
    readonly externalHint?: string
}

/** One `mermaid` fence as the `renderDiagram` slot receives it: hand it to the graph ext's `MermaidDiagram` (`{...diagram}`). */
export type MarkdownDiagram = {
    /** The Mermaid text of the fence. */
    readonly source: string
    /** The diagram's name (`labels.diagram`, numbered when the body has several). */
    readonly label: string
    /** The error title (`labels.diagramError`). */
    readonly errorTitle: string
}

/** One fenced code block as the `renderCode` slot receives it. */
export type MarkdownCode = {
    /** The info string of the fence (`ts`, `bash`), or `null` when the fence names none. */
    readonly language: string | null
    /** The exact code, as the author typed it (what Copy writes to the clipboard). */
    readonly value: string
}

/** A glossary term the body marks (0.58.0): the id of its note in the `Sidenotes` around the body, and the words as the prose writes them. */
export type MarkdownTerm = {
    readonly id: string
    /** Matched case-sensitively, as a whole word. */
    readonly term: string
}

/** Whether the Markdown content is a short console `"note"` (default) or a long-form published `"article"`. */
export type MarkdownKind = MarkdownArticleKind

export type MarkdownProps = NoChildren & {
    /** The markdown (CommonMark with GitHub tables, task lists, strikethrough, autolinks and footnotes). Raw HTML is never rendered. */
    readonly source: string
    /** The line length of the frame; `reading` by default. */
    readonly measure?: "reading" | "compact"
    /** Whether the content is a short console `"note"` (default) or a long-form published `"article"`. */
    readonly kind?: MarkdownKind
    /** Accessible name of the whole document, when it is worth naming. */
    readonly ariaLabel?: string
    readonly labels?: MarkdownLabels
    /** Decides whether a link leaves the site (opens in a new context and ends in the arrow). Default: an absolute http(s) URL. */
    readonly isExternal?: (href: string) => boolean
    /**
     * Draws the body of a fenced code block (syntax highlighting): the app supplies the highlighter, Grammar depends on none. The slot replaces ONLY the
     * code body; the `CodeBlock` frame, its language label and its Copy action stay Grammar's, and Copy always writes the original `value`.
     * Return the already-highlighted markup in a `data-grammar-fenced-code-highlight="true"` wrapper (Grammar styles the frame and scrolls it inline),
     * or `null` to keep the plain text (e.g. while the highlighter is still loading). A `mermaid` fence goes to `renderDiagram` when given.
     */
    readonly renderCode?: (code: MarkdownCode) => ReactNode
    /**
     * Draws a `mermaid` fence: the graph ext's `MermaidDiagram` (`@starci/grammar/core/ext/graph`), which the core never imports, so the app passes
     * it: `renderDiagram={(diagram) => <MermaidDiagram {...diagram} height="md" />}`. Without it a `mermaid` fence is shown as its source, a code block.
     */
    readonly renderDiagram?: (diagram: MarkdownDiagram) => ReactNode
    /**
     * Glossary terms (0.58.0): the first place each term stands in the body's prose (never in a heading, a link or code) is drawn as a
     * `SidenoteTerm` naming its note, so the body inside a `Sidenotes` explains its own words. Outside one the words stay plain.
     */
    readonly terms?: readonly MarkdownTerm[]
}

const DEFAULT_LABELS: Required<MarkdownLabels> = {
    copy: "Copy",
    copied: "Copied",
    copyError: "Could not copy. Select the code and copy it by hand.",
    lines: (first, last) => (first === last ? `line ${String(first)}` : `lines ${String(first)}–${String(last)}`),
    diagram: "Diagram",
    diagramError: "This diagram could not be drawn.",
    table: "Table",
    taskDone: "Done",
    taskOpen: "Not done",
    externalHint: "",
}

type Context = {
    readonly kind: MarkdownArticleKind
    readonly labels: Required<MarkdownLabels>
    readonly isExternal: (href: string) => boolean
    readonly definitions: ReadonlyMap<string, Definition>
    /** The label of every Mermaid fence, by node: a body with one diagram keeps the plain name, several are numbered. */
    readonly diagramLabels: ReadonlyMap<CodeNode, string>
    readonly renderCode: ((code: MarkdownCode) => ReactNode) | undefined
    readonly renderDiagram: ((diagram: MarkdownDiagram) => ReactNode) | undefined
    /** The marked terms of each text node, in order, never overlapping. */
    readonly termMarks: ReadonlyMap<TextNode, ReadonlyArray<TermMark>>
}

type TermMark = { readonly start: number; readonly end: number; readonly id: string }

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** The text nodes of the prose in document order: headings, links and code hold none a term may mark. */
const proseTexts = (node: Root | RootContent | PhrasingContent, into: TextNode[]): void => {
    if (node.type === "text") into.push(node)
    if (node.type === "heading" || node.type === "link" || node.type === "linkReference") return
    if ("children" in node) for (const child of node.children) proseTexts(child, into)
}

/** The first place of each term in the prose, as marks per text node. */
const termMarksOf = (tree: Root, terms: readonly MarkdownTerm[]): ReadonlyMap<TextNode, ReadonlyArray<TermMark>> => {
    const marks = new Map<TextNode, TermMark[]>()
    if (terms.length === 0) return marks
    const texts: TextNode[] = []
    proseTexts(tree, texts)
    for (const term of terms) {
        if (term.term.trim() === "") continue
        const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(term.term)}(?![\\p{L}\\p{N}_])`, "u")
        for (const text of texts) {
            const found = pattern.exec(text.value)
            if (found === null) continue
            const mark = { start: found.index, end: found.index + found[0].length, id: term.id }
            const own = marks.get(text) ?? []
            if (own.every((other) => mark.end <= other.start || mark.start >= other.end)) {
                marks.set(text, [...own, mark].sort((a, b) => a.start - b.start))
                break
            }
        }
    }
    return marks
}

/** A text node, its marked terms drawn as `SidenoteTerm`s. */
const TextOf = (props: { readonly node: TextNode; readonly context: Context }): ReactNode => {
    const marks = props.context.termMarks.get(props.node)
    if (marks === undefined) return props.node.value
    const parts: ReactNode[] = []
    let at = 0
    for (const mark of marks) {
        if (mark.start > at) parts.push(props.node.value.slice(at, mark.start))
        parts.push(<SidenoteTerm key={mark.start} id={mark.id}>{props.node.value.slice(mark.start, mark.end)}</SidenoteTerm>)
        at = mark.end
    }
    if (at < props.node.value.length) parts.push(props.node.value.slice(at))
    return parts
}

/** A fence: `CodeBlock` for plain code, or the same `CodeBlock` frame around the app's highlighted body. */
const FenceOf = (props: { readonly node: CodeNode; readonly context: Context }) => {
    const { node, context } = props
    const language = node.lang == null || node.lang === "" ? undefined : node.lang
    const rendered = context.renderCode?.({ language: language ?? null, value: node.value }) ?? null
    if (rendered === null || rendered === false) {
        return (
            <CodeBlock
                code={node.value}
                {...(language === undefined ? {} : { language })}
                lineNumbers={false}
                labels={{ copy: context.labels.copy, copied: context.labels.copied, copyError: context.labels.copyError, lines: context.labels.lines }}
            />
        )
    }
    const action = <CopyAction code={node.value} copyLabel={context.labels.copy} copiedLabel={context.labels.copied} copyErrorLabel={context.labels.copyError} />
    return (
        <div className="starci-core-code-block" data-component="CodeBlock" data-tier="frame" data-grammar-code-collapsed="false">
            {language === undefined ? null : (
                <div className="starci-core-code-block-head">
                    <span className="starci-core-code-block-title"><Badge>{language}</Badge></span>
                    {action}
                </div>
            )}
            <div className="starci-core-code-block-body">
                {language === undefined ? <div className="starci-core-code-block-bare">{rendered}<div className="starci-core-code-block-action">{action}</div></div> : rendered}
            </div>
        </div>
    )
}

const parse = (source: string): Root => parseMdast(source)

const collect = (node: Root | RootContent, definitions: Definition[], diagrams: CodeNode[]): void => {
    if (node.type === "definition") definitions.push(node)
    if (node.type === "code" && node.lang === "mermaid") diagrams.push(node)
    if ("children" in node) for (const child of node.children) collect(child, definitions, diagrams)
}

const headingTag = (depth: number): "h2" | "h3" | "h4" => (depth <= 2 ? "h2" : depth === 3 ? "h3" : "h4")

/** A Link label is text; the words of a link that wraps other marks (strong, code) are read as plain text. */
const wordsOf = (nodes: ReadonlyArray<PhrasingContent>): string =>
    nodes.map((node) => {
        if (node.type === "text" || node.type === "inlineCode") return node.value
        if (node.type === "break") return " "
        if ("children" in node) return wordsOf(node.children)
        return ""
    }).join("")

const LinkOf = (props: { readonly href: string; readonly nodes: ReadonlyArray<PhrasingContent>; readonly context: Context }) => {
    const { labels } = props.context
    if (!isSafeLink(props.href)) return <Inline nodes={props.nodes} context={props.context} />
    const external = props.context.isExternal(props.href)
    return (
        <Link
            href={props.href}
            {...(external ? { kind: "external" as const } : {})}
            {...(external && labels.externalHint !== "" ? { externalHint: labels.externalHint } : {})}
        >
            {wordsOf(props.nodes)}
        </Link>
    )
}

/** An image inside a line of text; one whose destination is not http(s) or relative is shown as its alt. */
const ImageOf = (props: { readonly src: string; readonly alt: string }) =>
    isSafeImage(props.src) && props.src !== "" ? <Image src={props.src} alt={props.alt} ratio="auto" fit="contain" /> : props.alt

const Inline = (props: { readonly nodes: ReadonlyArray<PhrasingContent>; readonly context: Context }) =>
    props.nodes.map((node, index) => <InlineNode key={index} node={node} context={props.context} />)

const InlineNode = (props: { readonly node: PhrasingContent; readonly context: Context }): ReactNode => {
    const { node, context } = props
    switch (node.type) {
        case "text":
            return <TextOf node={node} context={context} />
        case "strong":
            return <strong><Inline nodes={node.children} context={context} /></strong>
        case "emphasis":
            return <em><Inline nodes={node.children} context={context} /></em>
        case "delete":
            return <del><Inline nodes={node.children} context={context} /></del>
        case "inlineCode":
            return <Code>{node.value}</Code>
        case "break":
            return <br />
        case "link":
            return <LinkOf href={node.url} nodes={node.children} context={context} />
        case "linkReference": {
            const definition = context.definitions.get(node.identifier)
            return definition === undefined ? <Inline nodes={node.children} context={context} /> : <LinkOf href={definition.url} nodes={node.children} context={context} />
        }
        case "image":
            return <ImageOf src={node.url} alt={node.alt ?? ""} />
        case "imageReference":
            return <ImageOf src={context.definitions.get(node.identifier)?.url ?? ""} alt={node.alt ?? ""} />
        case "footnoteReference":
            return <sup>[{node.label ?? node.identifier}]</sup>
        case "html":
            // Raw HTML is never rendered: a comment is dropped, any other tag is shown as the characters the author typed.
            return node.value.startsWith("<!--") ? null : node.value
        default:
            return null
    }
}

/** A paragraph that holds only images is figures with captions, not a line of text. */
const imageOnly = (nodes: ReadonlyArray<PhrasingContent>): boolean =>
    nodes.some((node) => node.type === "image" || node.type === "imageReference") &&
    nodes.every((node) => node.type === "image" || node.type === "imageReference" || (node.type === "text" && node.value.trim() === ""))

const Figure = (props: { readonly node: PhrasingContent; readonly context: Context }): ReactNode => {
    const { node, context } = props
    if (node.type !== "image" && node.type !== "imageReference") return null
    const src = node.type === "image" ? node.url : (context.definitions.get(node.identifier)?.url ?? "")
    const alt = node.alt ?? ""
    if (src === "" || !isSafeImage(src)) return alt === "" ? null : <Text as="p">{alt}</Text>
    return <Image src={src} alt={alt} ratio="auto" fit="contain" {...(alt === "" ? {} : { caption: alt })} />
}

/** The tone of each callout kind (`> [!warning] Title`); a kind not listed reads as a note. */
const CALLOUT_TONES: Readonly<Record<string, PresentationState>> = {
    tip: "affirmative", hint: "affirmative", success: "affirmative", check: "affirmative", done: "affirmative",
    warning: "cautionary", caution: "cautionary", attention: "cautionary", question: "cautionary", help: "cautionary",
    danger: "negative", error: "negative", failure: "negative", bug: "negative",
    quote: "neutral", cite: "neutral", example: "neutral",
}

type Callout = { readonly title: string; readonly tone: PresentationState; readonly body: ReadonlyArray<RootContent> }

/** The callout a quote opens with `[!kind] Title` on its first line; `null` for a plain quote. With no title the kind names it. */
const calloutOf = (node: Blockquote): Callout | null => {
    const first = node.children[0]
    const lead = first?.type === "paragraph" ? first.children[0] : undefined
    if (first?.type !== "paragraph" || lead?.type !== "text") return null
    const head = /^\[!([\p{L}][\p{L}\p{N}_-]*)\][+-]?[ \t]*/u.exec(lead.value)
    const kind = head?.[1]?.toLowerCase()
    if (head === null || kind === undefined) return null
    // The title runs to the first line break of the paragraph, across its marks; the rest of the paragraph opens the body.
    const title: PhrasingContent[] = []
    const rest: PhrasingContent[] = []
    let isBody = false
    first.children.forEach((child, index) => {
        const value = child.type === "text" ? (index === 0 ? child.value.slice(head[0].length) : child.value) : null
        if (isBody) rest.push(child)
        else if (child.type === "break") isBody = true
        else if (value === null) title.push(child)
        else {
            const cut = value.indexOf("\n")
            title.push({ type: "text", value: cut === -1 ? value : value.slice(0, cut) })
            if (cut !== -1) {
                isBody = true
                rest.push({ type: "text", value: value.slice(cut + 1) })
            }
        }
    })
    const words = wordsOf(title).trim()
    return {
        title: words === "" ? kind.charAt(0).toUpperCase() + kind.slice(1) : words,
        tone: CALLOUT_TONES[kind] ?? "informative",
        body: [...(rest.length === 0 ? [] : [{ type: "paragraph" as const, children: rest }]), ...node.children.slice(1)],
    }
}

/** A callout is the static `Alert`: its title, then what the quote holds. */
const CalloutOf = (props: { readonly callout: Callout; readonly context: Context }) => (
    <Alert
        kind="callout"
        tone={props.callout.tone}
        title={props.callout.title}
        {...(props.callout.body.length === 0 ? {} : { description: <Blocks nodes={props.callout.body} context={props.context} isTight={props.callout.body.length === 1} /> })}
    />
)

const Blocks = (props: { readonly nodes: ReadonlyArray<RootContent>; readonly context: Context; readonly isTight?: boolean }) =>
    props.nodes.map((node, index) => <Block key={index} node={node} context={props.context} isTight={props.isTight === true} />)

const alignStyle = (align: "left" | "right" | "center" | null | undefined) => (align === null || align === undefined ? undefined : { textAlign: align })

const Block = (props: { readonly node: RootContent; readonly context: Context; readonly isTight: boolean }): ReactNode => {
    const { node, context } = props
    switch (node.type) {
        case "heading": {
            const Tag = headingTag(node.depth)
            return <Tag><Inline nodes={node.children} context={context} /></Tag>
        }
        case "paragraph":
            if (imageOnly(node.children)) return node.children.map((child, index) => <Figure key={index} node={child} context={context} />)
            return props.isTight
                ? <Inline nodes={node.children} context={context} />
                : <Text as="p" {...(context.kind === "article" ? { role: "reading.body" as const } : {})}><Inline nodes={node.children} context={context} /></Text>
        case "blockquote": {
            const callout = calloutOf(node)
            if (callout !== null) return <CalloutOf callout={callout} context={context} />
            return <blockquote><Blocks nodes={node.children} context={context} /></blockquote>
        }
        case "thematicBreak":
            return <hr />
        case "list": {
            const items = node.children.map((item, index) => {
                const isTask = item.checked !== null && item.checked !== undefined
                return (
                    <li key={index} {...(isTask ? { "data-grammar-markdown-task": item.checked === true ? "done" : "open" } : {})}>
                        {isTask ? <input type="checkbox" checked={item.checked === true} disabled readOnly aria-label={item.checked === true ? context.labels.taskDone : context.labels.taskOpen} /> : null}
                        <Blocks nodes={item.children} context={context} isTight={node.spread !== true && item.spread !== true} />
                    </li>
                )
            })
            return node.ordered === true ? <ol {...(node.start != null && node.start !== 1 ? { start: node.start } : {})}>{items}</ol> : <ul>{items}</ul>
        }
        case "code": {
            const diagramLabel = context.diagramLabels.get(node)
            if (diagramLabel !== undefined && context.renderDiagram !== undefined) {
                return context.renderDiagram({ source: node.value, label: diagramLabel, errorTitle: context.labels.diagramError })
            }
            return <FenceOf node={node} context={context} />
        }
        case "table": {
            const names = (node.children[0]?.children ?? []).map((cell) => wordsOf(cell.children))
            return (
                <MarkdownTableFrame label={context.labels.table}>
                    <table>
                        <thead>
                            {node.children.slice(0, 1).map((row, rowIndex) => (
                                <tr key={rowIndex}>
                                    {row.children.map((cell, cellIndex) => (
                                        <th key={cellIndex} scope="col" style={alignStyle(node.align?.[cellIndex])}><Inline nodes={cell.children} context={context} /></th>
                                    ))}
                                </tr>
                            ))}
                        </thead>
                        <tbody>
                            {node.children.slice(1).map((row, rowIndex) => (
                                <tr key={rowIndex}>
                                    {row.children.map((cell, cellIndex) => (
                                        <td key={cellIndex} data-label={names[cellIndex] ?? ""} style={alignStyle(node.align?.[cellIndex])}><Inline nodes={cell.children} context={context} /></td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </MarkdownTableFrame>
            )
        }
        case "footnoteDefinition":
            return (
                <Text as="div" role="caption">
                    [{node.label ?? node.identifier}] <Blocks nodes={node.children} context={context} isTight />
                </Text>
            )
        case "html":
            // Raw HTML is never rendered: a comment is dropped, any other markup is shown as the text the author typed.
            return node.value.startsWith("<!--") ? null : <Text as="p">{node.value}</Text>
        default:
            return null
    }
}

/**
 * Use when a markdown string is shown (an app never parses it into blocks or injects HTML); not for plain words (`Text`), or directives and highlights: the ext `Markdown`.
 *
 * A document body: a markdown string drawn with the grammar's own parts inside the reading frame (`MarkdownArticle`).
 * Headings are `h2` to `h4` (an `h1` is demoted to `h2`), a paragraph is `Text`, inline code is `Code`, a link is `Link` (an external
 * one opens in its own context and ends in the arrow), a table sits in `MarkdownTableFrame`, a fence is a `CodeBlock` with a Copy
 * action, a quote that opens with `[!warning] Title` is the static callout (`Alert kind="callout"`), a `mermaid` fence is what `renderDiagram` draws (the graph ext's `MermaidDiagram`; without it, the fence), an image is an `Image` captioned with its alt.
 *
 * The text is parsed to a syntax tree (mdast) and mapped node by node to elements: no HTML string is built or injected. Raw HTML is
 * shown as text (a comment is dropped); a link or image whose scheme is not http(s), mailto, tel or relative is shown as its words.
 * `terms` (optional) marks the first place of each glossary term in the prose as a `SidenoteTerm` (inside `Sidenotes`).
 * `renderCode` (optional) draws the code body of a fence (syntax highlighting supplied by the app); the frame, language label and Copy stay here.
 */
export const Markdown = ({ source, measure, kind = "note", ariaLabel, labels, isExternal = isExternalUrl, renderCode, renderDiagram, terms = NO_TERMS }: MarkdownProps) => {
    const tree = useMemo(() => parse(source), [source])
    const { copy, copied, copyError, lines, diagram, diagramError, table, taskDone, taskOpen, externalHint } = { ...DEFAULT_LABELS, ...stripUndefined(labels) }
    const context = useMemo<Context>(() => {
        const definitions: Definition[] = []
        const diagrams: CodeNode[] = []
        collect(tree, definitions, diagrams)
        return {
            kind,
            labels: { copy, copied, copyError, lines, diagram, diagramError, table, taskDone, taskOpen, externalHint },
            isExternal,
            renderCode,
            renderDiagram,
            definitions: new Map(definitions.map((definition) => [definition.identifier, definition])),
            diagramLabels: new Map(diagrams.map((node, index) => [node, diagrams.length > 1 ? `${diagram} ${index + 1}` : diagram])),
            termMarks: termMarksOf(tree, terms),
        }
    }, [tree, kind, terms, isExternal, renderCode, renderDiagram, copy, copied, copyError, lines, diagram, diagramError, table, taskDone, taskOpen, externalHint])
    return (
        <MarkdownArticle {...(measure === undefined ? {} : { measure })} kind={kind} {...(ariaLabel === undefined ? {} : { ariaLabel })}>
            <Blocks nodes={tree.children} context={context} />
        </MarkdownArticle>
    )
}

const NO_TERMS: readonly MarkdownTerm[] = []

const stripUndefined = (labels: MarkdownLabels | undefined): MarkdownLabels =>
    Object.fromEntries(Object.entries(labels ?? {}).filter(([, value]) => value !== undefined))
