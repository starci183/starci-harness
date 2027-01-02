"use client"

import { withRegionLoading } from "../../regionScope.js"
import { useInComposer } from "../../composerContext.js"
import { TextArea as HeroTextArea, TextField as HeroTextField } from "@heroui/react"
import { useEffect, useId, useMemo, useState, type ClipboardEvent, type CSSProperties, type KeyboardEvent, type ReactNode } from "react"
import { GroundScope } from "../../groundContext.js"
import { useSurfaceHost } from "../../surfaceContext.js"
import { IconButton } from "../../leaf/IconButton/index.js"
import type { GlyphName } from "../../leaf/Icon/glyphs.js"
import type { IconSource } from "../../leaf/Icon/index.js"
import {
    FieldDescription,
    FieldErrorText,
    FieldLabel,
    FieldSkeletonScope,
    isFieldInvalid,
    vendorFieldProps,
    type FieldControlProps,
    type FieldSkeletonControl,
} from "../../leaf/Field/index.js"
import type { NoChildren } from "../../tier.js"
import { SecretTextarea } from "./SecretTextarea.js"

/** One person or agent the reader can mention. `label` is what is inserted after the trigger. */
export type TextareaMentionOption = {
    readonly id: string
    readonly label: string
    /** A second muted line in the suggestion list (role, handle). */
    readonly description?: string
}

/**
 * Mention suggestions: typing the trigger (default `@`) at a word start opens a list filtered by what follows it;
 * ArrowUp/ArrowDown move, Enter or Tab inserts `trigger + label + space`, Escape closes. Works on a controlled value
 * (`value` + `onValueChange`), because inserting a mention rewrites the text.
 */
export type TextareaMentions = {
    readonly options: ReadonlyArray<TextareaMentionOption>
    /** Accessible name of the suggestion list, e.g. "People to mention". */
    readonly label: string
    readonly trigger?: string
    /** Called after a mention was inserted. */
    readonly onSelect?: (option: TextareaMentionOption) => void
}

/**
 * The send action of a chat composer: a round accent icon button at the end of the box, after `endActions`, level with the last line as the box grows. The glyph is
 * the look at every width; `label` is its name.
 */
export type TextareaSend = {
    /** The accessible name, e.g. "Send". */
    readonly label: string
    readonly onPress: () => void
    readonly isDisabled?: boolean
    readonly isPending?: boolean
    /** The page has its own main act beside the talk, so sending is not it: the button stays a quiet one in every state. */
    readonly isSecondary?: boolean
    /**
     * The glyph of the action: `send` (default, an arrow up), or `stop` while an answer the reader asked for is still streaming, so the same button stops it
     * (`label` then names the stop, e.g. "Stop"). The button keeps its place, size and look.
     */
    readonly glyph?: "send" | "stop"
}

/**
 * One action inside the box at its start, before the text: an attach, an emoji picker. A bare icon button with its own accessible name;
 * it stays at the bottom start as the box grows. The glyph is one of Grammar's
 * (`glyph`, e.g. `attach`) or the app's own icon (`source`).
 */
export type TextareaStartAction = {
    /** Accessible name, e.g. "Attach a file". */
    readonly label: string
    readonly onPress: () => void
    readonly isDisabled?: boolean
} & ({ readonly glyph: GlyphName; readonly source?: never } | { readonly source: IconSource; readonly glyph?: never })

/** A chat composer (every chat) starts at 1 line, the control height. */
export const COMPOSER_MIN_ROWS = 1
/** A chat composer grows with its text up to 6 lines and then scrolls. */
export const COMPOSER_MAX_ROWS = 6
/** The fewest lines a text area shows whose app names none: it is as tall as its words, from one line. */
export const DEFAULT_ROWS = 1
/** The same for source code and for a secret of several lines: an empty box of one line would say that one line is wanted. */
export const DEFAULT_BLOCK_ROWS = 4
/** The share of `maxLength` from which the `count / max` shows (unless `isCountShown`): 80%, the point where the budget starts to matter. */
export const COUNT_NEAR_LIMIT = 0.8

type TextareaBaseProps = NoChildren & {
    readonly id?: string
    readonly placeholder?: string
    /**
     * The fewest lines it shows, however short the text (default 1; 4 for `isCode` and `kind="secret"`). It is as tall as its words above that, with no grip and no bar of its own,
     * so name a number only where the length is part of the question. A chat composer (a Textarea with `onSubmitShortcut`) ignores it: it always starts at
     * `COMPOSER_MIN_ROWS` line (1, the control height), grows with its text up to `COMPOSER_MAX_ROWS` (6), then scrolls,
     * and shrinks back when the text is cleared.
     */
    readonly rows?: number
    /**
     * Initial unresolved content, with skeleton parity: the ready anatomy at the same props (label,
     * description, control box, options) inside an inert, `aria-busy` scope, its control box painted as a Skeleton and its
     * value or mark not drawn, so the loading field keeps the ready box. Nothing is invalid or pending while it loads.
     */
    readonly isLoading?: boolean
    /** Focus left the textarea. */
    readonly onBlur?: () => void
    /** The native paste event of the textarea. */
    readonly onPaste?: (event: ClipboardEvent<HTMLTextAreaElement>) => void
    /** Focuses the textarea when it mounts. */
    readonly autoFocus?: boolean
}

type TextTextareaProps = TextareaBaseProps & FieldControlProps & {
    readonly kind?: "text"
    readonly value?: string
    readonly defaultValue?: string
    readonly revealLabel?: never
    readonly hideLabel?: never
    /**
     * The longest value. A live `count / max` shows beside the guidance only near the limit, from `COUNT_NEAR_LIMIT` (80%) of it, and
     * past it as invalid; below that nothing is drawn, so a chat composer does not carry "0/4000" while the reader types a line.
     */
    readonly maxLength?: number
    /** The `count / max` shows at every length, for a field whose budget is part of the task (a bio, a headline). Needs `maxLength`. */
    readonly isCountShown?: boolean
    readonly minLength?: number
    /**
     * The value is source code: the mono face with tab stops of four, lines that keep their length and scroll sideways, and no spell check,
     * capitals or correction from the keyboard. For a code answer or a snippet the reader writes; a highlighted read-only block is `CodeBlock`.
     */
    readonly isCode?: boolean
    readonly onValueChange?: (value: string) => void
    /**
     * Chat composer shortcut: Enter (without Shift, outside an IME composition and with no suggestion list open) calls this
     * instead of breaking the line; Shift+Enter still breaks the line.
     */
    readonly onSubmitShortcut?: () => void
    /**
     * Chat composer send action, inside the box at its end. Use it with `onSubmitShortcut`; the same `onPress` should run for both. The app keeps the draft; a press
     * never empties it unsent.
     */
    readonly send?: TextareaSend
    /** One action inside the box at its start (attach, emoji). The text starts after it; the mention list is unaffected. On a form, with no `send`, the box looks like every other field. */
    readonly startAction?: TextareaStartAction
    /** The composer's other commands, inside the box before its send: `IconButton`s (attach, voice, a "more" menu's trigger). They stand bare, 4 apart, level with the last line. */
    readonly endActions?: ReactNode
    /**
     * What the message is written with, at the start of the composer's foot: the `Button endCaret` of a `DropdownMenu` that picks who answers. With it the box always has two rows: the words
     * over its whole width, and under them the foot, this at its start and the commands with the send at its end.
     */
    readonly footStart?: ReactNode
    readonly mentions?: TextareaMentions
}

/**
 * A secret of several lines the reader pastes (a private key). It is hidden at once, behind the same eye as a password's: twelve dots stand in the box whatever the
 * length, and the value is in the app's state alone until the reader shows it. So the app holds it (`value`, `onValueChange`), and there is no `name`: a native submit
 * would send the dots. A secret the product holds is a `CopyField`.
 */
export type SecretTextareaProps = TextareaBaseProps & Omit<FieldControlProps, "name" | "isReadOnly"> & {
    readonly kind: "secret"
    readonly value: string
    readonly onValueChange: (value: string) => void
    /** The accessible names of the eye, as on `Input`: what a press does while the value is hidden, and while it shows. */
    readonly revealLabel: string
    readonly hideLabel: string
    readonly name?: never
    readonly isReadOnly?: never
    readonly defaultValue?: never
    readonly maxLength?: never
    readonly minLength?: never
    readonly isCountShown?: never
    readonly isCode?: never
    readonly onSubmitShortcut?: never
    readonly send?: never
    readonly startAction?: never
    readonly endActions?: never
    readonly footStart?: never
    readonly mentions?: never
}

export type TextareaProps = TextTextareaProps | SecretTextareaProps

type MentionQuery = { readonly start: number; readonly end: number; readonly text: string }

const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()

/** The trigger word that ends at the caret (`@an` in "hi @an|"), or null. The trigger must start the text or follow a space. */
export const findMentionQuery = (text: string, caret: number, trigger = "@"): MentionQuery | null => {
    const before = text.slice(0, caret)
    const at = before.lastIndexOf(trigger)
    if (at < 0) return null
    if (at > 0 && !/\s/.test(before.charAt(at - 1))) return null
    const query = before.slice(at + trigger.length)
    if (/\s/.test(query)) return null
    return { start: at, end: caret, text: query }
}

/** Options whose label (accent- and case-insensitive) contains the query, at most eight. */
export const filterMentionOptions = (options: ReadonlyArray<TextareaMentionOption>, query: string): ReadonlyArray<TextareaMentionOption> => {
    const q = fold(query)
    return options.filter((o) => fold(o.label).includes(q) || fold(o.description ?? "").includes(q)).slice(0, 8)
}

/*
 * Consumer hook: `starci-core-textarea` names this control's root for a consumer or family
 * stylesheet. No shipped sheet paints it: the root is drawn as a whole by `.starci-core-field`, so
 * a rule on the hook adds to the shared anatomy and never has to replace it.
 */

const rowsOf = ({ rows, isCode, kind }: { readonly [K in "rows" | "isCode" | "kind"]?: TextareaProps[K] | undefined }): number => rows ?? (isCode === true || kind === "secret" ? DEFAULT_BLOCK_ROWS : DEFAULT_ROWS)

/** A chat composer: what is written is sent, or the box holds commands of its own. */
const isComposerOf = (props: Pick<TextareaProps, "onSubmitShortcut" | "send" | "startAction" | "endActions" | "footStart">): boolean =>
    props.onSubmitShortcut !== undefined || props.send !== undefined || props.startAction !== undefined || props.endActions !== undefined || props.footStart !== undefined

/** The box a loading text area holds: its own lines, or the one line of a composer with its commands. */
const loadingBoxOf = (props: TextareaProps): FieldSkeletonControl => isComposerOf(props)
    ? { kind: "field", isComposer: true, ...(props.footStart === undefined ? {} : { hasFoot: true as const }) }
    : rowsOf(props) === 1 ? { kind: "field" } : { kind: "field", rows: rowsOf(props) }

/**
 * Skeleton parity: `isLoading` renders the ready anatomy at the same props inside
 * `FieldSkeletonScope` (inert, `aria-busy`, control box painted as a Skeleton), so the loading field keeps the ready box.
 */
const TextareaInner = ({ isLoading = false, ...props }: TextareaProps) => isLoading
    ? <FieldSkeletonScope component="Textarea" field={props} control={loadingBoxOf(props)} />
    : props.kind === "secret" ? <SecretTextarea {...props} /> : <TextareaControl {...props} />

/** Multi-line text with the shared field anatomy, an optional Enter-to-submit shortcut and optional mention suggestions. */
const TextareaControl = ({
    kind: _kind,
    revealLabel: _revealLabel,
    hideLabel: _hideLabel,
    isCode = false,
    id,
    placeholder,
    value,
    defaultValue,
    rows: givenRows,
    send,
    startAction,
    endActions,
    footStart,
    maxLength,
    isCountShown = false,
    minLength,
    onValueChange,
    onSubmitShortcut,
    mentions,
    onBlur,
    onPaste,
    autoFocus = false,
    ...field
}: Omit<TextTextareaProps, "isLoading">) => {
    const [uncontrolledLength, setUncontrolledLength] = useState((defaultValue ?? "").length)
    const length = value === undefined ? uncontrolledLength : value.length
    const showsCount = maxLength !== undefined && (isCountShown || length >= Math.ceil(maxLength * COUNT_NEAR_LIMIT))
    const generatedId = useId()
    const controlId = id ?? `textarea-${generatedId}`
    const listId = `${controlId}-mentions`
    const trigger = mentions?.trigger ?? "@"
    const [query, setQuery] = useState<MentionQuery | null>(null)
    const [active, setActive] = useState(0)
    const suggestions = useMemo(
        () => (mentions === undefined || query === null ? [] : filterMentionOptions(mentions.options, query.text)),
        [mentions, query],
    )
    const isOpen = suggestions.length > 0

    const readQuery = (control: HTMLTextAreaElement) => {
        if (mentions === undefined) return
        const next = control.selectionStart === control.selectionEnd ? findMentionQuery(control.value, control.selectionStart, trigger) : null
        setQuery(next)
        setActive(0)
    }

    const insert = (option: TextareaMentionOption) => {
        const control = document.getElementById(controlId)
        if (!(control instanceof HTMLTextAreaElement) || query === null) return
        const text = control.value
        const inserted = `${trigger}${option.label} `
        const next = `${text.slice(0, query.start)}${inserted}${text.slice(query.end)}`
        const caret = query.start + inserted.length
        onValueChange?.(next)
        setUncontrolledLength(next.length)
        setQuery(null)
        mentions?.onSelect?.(option)
        requestAnimationFrame(() => {
            control.focus()
            control.setSelectionRange(caret, caret)
        })
    }

    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (isOpen) {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault()
                const step = event.key === "ArrowDown" ? 1 : -1
                setActive((current) => (current + step + suggestions.length) % suggestions.length)
                return
            }
            if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault()
                const option = suggestions[active]
                if (option !== undefined) insert(option)
                return
            }
            if (event.key === "Escape") {
                event.preventDefault()
                setQuery(null)
                return
            }
        }
        if (onSubmitShortcut !== undefined && event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            onSubmitShortcut()
        }
    }

    const isComposer = isComposerOf({ onSubmitShortcut, send, startAction, endActions, footStart } as Pick<TextareaProps, "onSubmitShortcut" | "send" | "startAction" | "endActions" | "footStart">)
    const rows = rowsOf({ rows: givenRows, isCode })
    // A text area is as tall as its words by the sheet (`field-sizing`); a browser that lacks it gets the height here.
    useEffect(() => {
        if (isComposer || CSS.supports("field-sizing", "content")) return
        const control = document.getElementById(controlId)
        if (!(control instanceof HTMLTextAreaElement)) return
        control.style.blockSize = "auto"
        control.style.blockSize = `${control.scrollHeight + control.offsetHeight - control.clientHeight}px`
    }, [isComposer, controlId, value, length])
    // A composer grows with its text: the box takes its content height between the 1-line floor (the control height) and the 6-line ceiling. Words that run over
    // one line beside the commands are marked (`data-grammar-composer-stacked`): the sheet gives them the box's width on a phone, the commands on a row under them.
    useEffect(() => {
        if (!isComposer) return
        const control = document.getElementById(controlId)
        if (!(control instanceof HTMLTextAreaElement)) return
        const box = control.parentElement
        const fit = () => {
            const style = getComputedStyle(control)
            const line = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.5
            const padding = Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom)
            const border = Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.borderBottomWidth)
            // Asked in the one-row form every time, so the answer never depends on the answer before.
            box?.removeAttribute("data-grammar-composer-stacked")
            control.style.blockSize = "auto"
            if (control.value !== "" && control.scrollHeight - padding > line * 1.5) box?.setAttribute("data-grammar-composer-stacked", "")
            const height = control.scrollHeight + (style.boxSizing === "border-box" ? border : 0)
            control.style.blockSize = `${Math.min(Math.max(height, COMPOSER_MIN_ROWS * line + padding + border), COMPOSER_MAX_ROWS * line + padding + border)}px`
        }
        fit()
        if (box === null || typeof ResizeObserver === "undefined") return
        let width = box.clientWidth
        const observer = new ResizeObserver(() => {
            if (box.clientWidth === width) return
            width = box.clientWidth
            fit()
        })
        observer.observe(box)
        return () => observer.disconnect()
    }, [isComposer, controlId, value, length])

    const activeId = isOpen ? `${listId}-${suggestions[active]?.id ?? ""}` : undefined
    const inComposer = useInComposer()
    // What is sent, or stands in a chat, is a message and wears the composer's look; commands on a form leave the box a field.
    const isInChat = useSurfaceHost() === "chat"
    const isOfChat = isInChat || send !== undefined || onSubmitShortcut !== undefined

    return (
        <HeroTextField
            data-tier="branch"
            data-component="Textarea"
            {...(inComposer || isComposer ? { "data-grammar-in-composer": "" } : {})}
            className="starci-core-field starci-core-textarea"
            fullWidth
            {...vendorFieldProps(field)}
            isReadOnly={field.isReadOnly === true}
            {...(value === undefined ? defaultValue === undefined ? {} : { defaultValue } : { value })}
            {...(maxLength === undefined ? {} : { maxLength })}
            {...(minLength === undefined ? {} : { minLength })}
            onChange={(next) => {
                setUncontrolledLength(next.length)
                onValueChange?.(next)
                // Text can arrive without a key release (IME, paste, a phone keyboard, dictation): re-read the trigger then too.
                if (mentions !== undefined) {
                    queueMicrotask(() => {
                        const control = document.getElementById(controlId)
                        if (control instanceof HTMLTextAreaElement) readQuery(control)
                    })
                }
            }}
        >
            <FieldLabel isHidden={field.isLabelHidden} isRequired={field.isRequired}>{field.label}</FieldLabel>
            <div className="starci-core-textarea-anchor">
                <div className="starci-core-textarea-box" {...(isComposer ? { "data-grammar-composer-box": inComposer ? "hosted" : "own" } : {})} {...(isComposer && isOfChat ? { "data-grammar-composer-of": "chat" } : {})} {...(footStart === undefined ? {} : { "data-grammar-composer-foot": "true" })}>
                    {startAction === undefined ? null : (
                        <GroundScope value={{ kind: "band" }}>
                            <IconButton
                                {...(startAction.glyph === undefined ? { source: startAction.source } : { glyph: startAction.glyph })}
                                label={startAction.label}
                                onPress={startAction.onPress}
                                {...(startAction.isDisabled === undefined ? {} : { isDisabled: startAction.isDisabled })}
                            />
                        </GroundScope>
                    )}
                    <HeroTextArea
                        id={controlId}
                        rows={isComposer ? COMPOSER_MIN_ROWS : rows}
                        {...(isComposer ? {} : { style: { "--_textarea-rows": rows } as CSSProperties })}
                        {...(isComposer ? { "data-grammar-composer": "true" } : {})}
                        {...(placeholder === undefined ? {} : { placeholder })}
                        className="starci-core-textarea-control"
                        data-grammar-field-control="true"
                        {...(isCode ? { "data-grammar-textarea-code": "true", wrap: "off", spellCheck: false, autoCapitalize: "off", autoCorrect: "off" } : {})}
                        onKeyDown={onKeyDown}
                        {...(autoFocus ? { autoFocus: true } : {})}
                        {...(onPaste === undefined ? {} : { onPaste })}
                        onBlur={() => {
                            if (mentions !== undefined) setQuery(null)
                            onBlur?.()
                        }}
                        {...(mentions === undefined
                            ? {}
                            : {
                                onKeyUp: (event: KeyboardEvent<HTMLTextAreaElement>) => {
                                    if (!["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(event.key)) readQuery(event.currentTarget)
                                },
                                onClick: (event: { currentTarget: HTMLTextAreaElement }) => readQuery(event.currentTarget),
                                "aria-autocomplete": "list" as const,
                                // A textbox may carry aria-controls / aria-autocomplete / aria-activedescendant, not aria-expanded (ARIA 1.2);
                                // both references are set only while the list exists, so they never point at a missing element.
                                ...(activeId === undefined ? {} : { "aria-controls": listId, "aria-activedescendant": activeId }),
                            })}
                    />
                    {mentions === undefined || !isOpen ? null : (
                        <ul id={listId} role="listbox" aria-label={mentions.label} className="starci-core-mention-list" data-grammar-mention-list="true">
                            {suggestions.map((option, index) => (
                                <li
                                    key={option.id}
                                    id={`${listId}-${option.id}`}
                                    role="option"
                                    aria-selected={index === active}
                                    className="starci-core-mention-option"
                                    data-grammar-mention-active={index === active ? "true" : "false"}
                                    onMouseDown={(event) => {
                                        event.preventDefault()
                                        insert(option)
                                    }}
                                    onMouseEnter={() => setActive(index)}
                                >
                                    <span className="starci-core-mention-label">{option.label}</span>
                                    {option.description === undefined ? null : <span className="starci-core-mention-description">{option.description}</span>}
                                </li>
                            ))}
                        </ul>
                    )}
                    {footStart === undefined ? null : <GroundScope value={{ kind: "band" }}><span className="starci-core-textarea-foot">{footStart}</span></GroundScope>}
                    {endActions === undefined ? null : <GroundScope value={{ kind: "band" }}><span className="starci-core-textarea-end">{endActions}</span></GroundScope>}
                    {send === undefined ? null : (
                        <IconButton
                            glyph={send.glyph === "stop" ? "stop" : "arrow-up"}
                            variant={send.isSecondary === true ? "border" : "primary"}
                            label={send.label}
                            onPress={send.onPress}
                            {...(send.isDisabled === undefined ? {} : { isDisabled: send.isDisabled })}
                            {...(send.isPending === undefined ? {} : { isPending: send.isPending })}
                        />
                    )}
                </div>
            </div>
            {field.description == null && !showsCount ? null : (
                <div className="starci-core-field-meta">
                    <FieldDescription>{field.description}</FieldDescription>
                    {maxLength === undefined || !showsCount ? null : (
                        <span
                            className="starci-core-field-count"
                            data-grammar-field-count="true"
                            data-grammar-invalid={isFieldInvalid(field) || length > maxLength ? "true" : "false"}
                        >
                            {length}/{maxLength}
                        </span>
                    )}
                </div>
            )}
            <FieldErrorText>{field.errorMessage}</FieldErrorText>
        </HeroTextField>
    )
}

/**
 * Skeleton parity: `isLoading` renders the ready anatomy at the same props inside
 * `FieldSkeletonScope` (inert, `aria-busy`, control box painted as a Skeleton), so the loading field keeps the ready box.
 * Use for a value that may run over lines, or a secret of several lines; not for one line: `Input`.
 */
export const Textarea = withRegionLoading(TextareaInner)
