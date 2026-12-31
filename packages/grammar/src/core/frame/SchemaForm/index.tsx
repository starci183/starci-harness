"use client"

import { useId, type FocusEvent, type ReactNode } from "react"
import { SchemaFieldStateScope, type SchemaFieldState } from "../../schemaFieldContext.js"
import { Input } from "../../branch/Input/index.js"
import { Select } from "../../branch/Select/index.js"
import { Textarea } from "../../branch/Textarea/index.js"
import { FileDropzone } from "../../branch/FileDropzone/index.js"
import { Badge } from "../../leaf/Badge/index.js"
import { Button } from "../../leaf/Button/index.js"
import { Icon } from "../../leaf/Icon/index.js"
import { HeroArrowDown, HeroArrowUp, HeroCheck, HeroExclamationCircle, HeroPencil, HeroTrash } from "../../leaf/Icon/heroicons.js"
import { IconButton } from "../../leaf/IconButton/index.js"
import { Meter } from "../../leaf/Meter/index.js"
import { NumberField } from "../../leaf/NumberField/index.js"
import { Switch } from "../../leaf/Switch/index.js"
import { TypingDots } from "../../leaf/TypingDots/index.js"
import { LoadingScope, useIsLoading } from "../../regionScope.js"
import { Stand } from "../../standingContext.js"
import type { NoChildren } from "../../tier.js"
import {
    emptyOf,
    isBlank,
    joinPath,
    kindOf,
    lineOf,
    schemaFormMissing,
    sumOf,
    valueAt,
    withValueAt,
    type SchemaFormField,
    type SchemaFormLine,
    type SchemaFormPath,
    type SchemaFormValue,
} from "./schema.js"

export * from "./schema.js"

/** What the form says about a field besides its value: the person edited it by hand (the agent leaves it alone), or the agent is writing it now. */
export type SchemaFormMark = "edited" | "writing"

/** The decision on one of the agent's proposals. */
export type SchemaFormDecision = "accept" | "reject"

/** The words of the form, all the app's: Grammar writes none. */
export type SchemaFormLabels = {
    /** The marker on a field the person edited by hand, e.g. "You edited". */
    readonly edited: string
    /** The status on a field the agent is writing, e.g. "Claude is writing". */
    readonly writing: string
    /** The line under a required field left empty, e.g. "Needed". */
    readonly missing: string
    /** The title over the agent's proposed words under a field, e.g. "Claude suggests". */
    readonly proposes: string
    readonly accept: string
    readonly reject: string
    /** The accessible name of the remove button of one item, e.g. `Remove ${item}`. */
    readonly remove: (item: string) => string
    readonly moveUp: (item: string) => string
    readonly moveDown: (item: string) => string
    /** The note beside an add button that has reached `maxItems`, e.g. `At most ${max}`. */
    readonly atMost: (max: number) => string
    /** The prompt inside the default upload zone, e.g. "Drop a file or choose one". */
    readonly uploadPrompt: string
    /** What a field with no value reads in the view layout, e.g. "Not set". */
    readonly empty: string
}

/**
 * What the numbers under `valueKey` of an array's items add up to, read under the list. With a `max` it is a Meter against that limit ("15 of 15 seconds"); without one it is a
 * total in words ("Total 30 seconds"), under the numbers it adds.
 */
export type SchemaFormMeter =
    | {
        /** The key of each item that holds the number to add up. */
        readonly valueKey: string
        readonly max: number
        /** The meter's name and the reading beside it, e.g. `${sum} / ${max} seconds`. */
        readonly name: string
        readonly reading: (sum: number, max: number) => string
    }
    | {
        readonly valueKey: string
        readonly max?: never
        readonly name?: never
        /** The total in words, e.g. `Total ${sum} seconds`. */
        readonly reading: (sum: number) => string
    }

/** A value the app could not save: why, in a sentence, and the two ways out. The field keeps what the person typed. */
export type SchemaFormUnsaved = {
    readonly reason: string
    readonly retry: { readonly label: string; readonly onPress: () => void }
    readonly discard: { readonly label: string; readonly onPress: () => void }
}

/** What the upload slot draws, and the one way it hands a value back. */
export type SchemaFormUploadSlot = {
    readonly path: SchemaFormPath
    readonly title: string
    readonly kind: "image" | "file"
    /** The field holds several: `value` is a list and so is what `onChange` takes, at most `maxItems` of them. */
    readonly isMany: boolean
    readonly maxItems?: number
    readonly accept?: string
    /** What the field holds now (the app decides what an uploaded file is: a url, an id, a list of them). */
    readonly value: unknown
    readonly onChange: (next: unknown) => void
    readonly isReadOnly: boolean
}

export type SchemaFormProps = NoChildren & {
    /** Names the form for assistive technology. */
    readonly label: string
    /** The root of the schema: an object, its `properties` the fields in the order they are drawn. */
    readonly schema: SchemaFormField
    readonly value: SchemaFormValue
    /** The whole value after a change, and the path that changed. The form keeps no copy: the app applies it and passes the new value. */
    readonly onChange: (next: SchemaFormValue, change: { readonly path: SchemaFormPath }) => void
    readonly labels: SchemaFormLabels
    /** The mark of each field by path (see `SchemaFormMark`). A `writing` field is read-only. */
    readonly marks?: Readonly<Record<SchemaFormPath, SchemaFormMark>>
    /** The agent's proposed value for a field, by path: drawn under the field, which still holds the old one, as the new words with Reject and Accept. */
    readonly proposals?: Readonly<Record<SchemaFormPath, unknown>>
    readonly onProposal?: (path: SchemaFormPath, decision: SchemaFormDecision) => void
    /** What the app could not save, by path: the reason and the two ways out stand under the field. */
    readonly unsaved?: Readonly<Record<SchemaFormPath, SchemaFormUnsaved>>
    /** The person left a field: the moment to save what was typed. */
    readonly onLeave?: (path: SchemaFormPath) => void
    /**
     * The person pressed the remove button of an item, whose path this is. With it the form removes nothing: the app asks first, then writes `withoutItemAt(value, path)`.
     * Left out, the item goes at the press.
     */
    readonly onRemove?: (path: SchemaFormPath) => void
    /** A limit or a total read from the items of an array, by the array's path. */
    readonly meters?: Readonly<Record<SchemaFormPath, SchemaFormMeter>>
    /** The upload slot for `image` and `file` fields; without it the form draws a `FileDropzone` and hands the chosen files to `onUpload`. */
    readonly upload?: (slot: SchemaFormUploadSlot) => ReactNode
    readonly onUpload?: (path: SchemaFormPath, files: Array<File>) => void
    /** Draws every field as its value in words (the view layout) instead of controls; `editable` lists the exceptions. */
    readonly readOnly?: boolean
    /** Paths of the fields that stay controls inside a read-only form (an approval card with one field to fix). A path of a group or an array opens everything under it. */
    readonly editable?: readonly SchemaFormPath[]
    /** `form` (default): the label over the control. `kv`: the label in a column beside the value or control, the layout of a card of facts. */
    readonly layout?: "form" | "kv"
    /** The required fields left empty are marked (default true). */
    readonly showMissing?: boolean
    /** The values are still arriving: every control draws as the geometry of its ready box, inert. */
    readonly isLoading?: boolean
}

type Context = {
    readonly id: string
    readonly root: SchemaFormValue
    readonly props: SchemaFormProps
    readonly missing: ReadonlySet<SchemaFormPath>
    readonly set: (path: SchemaFormPath, next: unknown) => void
    readonly isEditable: (path: SchemaFormPath) => boolean
}

const titleOf = (field: SchemaFormField, key: string): string => field.title ?? key

const textOf = (value: unknown): string => {
    if (value === undefined || value === null) return ""
    if (typeof value === "string") return value
    if (typeof value === "number" || typeof value === "boolean") return String(value)
    if (Array.isArray(value)) return value.map(textOf).join(", ")
    return ""
}

const optionsOf = (field: SchemaFormField): readonly { readonly id: string; readonly label: string }[] =>
    field.oneOf !== undefined
        ? field.oneOf.map((choice) => ({ id: String(choice.const), label: choice.title ?? String(choice.const) }))
        : (field.enum ?? []).map((one) => ({ id: String(one), label: String(one) }))

/** The words a choice's stored value is shown as. */
const choiceLabel = (field: SchemaFormField, value: unknown): string => optionsOf(field).find((option) => option.id === String(value))?.label ?? textOf(value)

const namedWithUnit = (field: SchemaFormField, title: string): string => (field.unit === undefined ? title : `${title} (${field.unit})`)

/** Whose words these are: the person's by hand, or the agent's while it writes. */
const Mark = ({ mark, labels }: { readonly mark: SchemaFormMark; readonly labels: SchemaFormLabels }) => (
    <span className="starci-core-schema-mark" data-grammar-schema-mark={mark}>
        {mark === "edited" ? <Icon source={HeroPencil} usage="text" /> : <TypingDots label={labels.writing} />}
        {mark === "edited" ? labels.edited : labels.writing}
    </span>
)

/** The label of a control: its title with the unit, then the marker (the hand edit, the agent writing). */
const LabelWithMarks = ({ name, mark, labels }: { readonly name: string; readonly mark: SchemaFormMark | undefined; readonly labels: SchemaFormLabels }) => (
    <span className="starci-core-schema-label">
        <span>{name}</span>
        {mark === undefined ? null : <Mark mark={mark} labels={labels} />}
    </span>
)

/** The words that wait for a decision under a field, with its two buttons on the grey ground: beside the words where there is room, the one that changes something last. */
const Decision = ({ kind, title, path, children, first, last }: {
    readonly kind: "proposal" | "unsaved"
    readonly title?: string
    readonly path: SchemaFormPath
    readonly children: ReactNode
    readonly first: { readonly label: string; readonly onPress: () => void }
    readonly last: { readonly label: string; readonly onPress: () => void }
}) => (
    <Stand isOnFill>
        <div
            className="starci-core-schema-decision"
            data-grammar-schema-decision={kind}
            {...(kind === "proposal" ? { role: "group", "aria-label": title, "data-grammar-schema-proposal": path } : { role: "status", "data-grammar-schema-unsaved": path })}
        >
            <div className="starci-core-schema-decision-words">
                {title === undefined ? null : <span className="starci-core-schema-decision-title">{title}</span>}
                <p className="starci-core-schema-decision-text">{children}</p>
            </div>
            <span className="starci-core-schema-decision-actions">
                <Button onPress={first.onPress}>{first.label}</Button>
                <Button onPress={last.onPress}>{last.label}</Button>
            </span>
        </div>
    </Stand>
)

const proposedAt = (path: SchemaFormPath, ctx: Context): unknown => {
    const { proposals } = ctx.props
    return proposals !== undefined && Object.prototype.hasOwnProperty.call(proposals, path) ? proposals[path] : undefined
}

/** What stands under a field besides its guidance: the save that failed, then the agent's proposal. */
const Decisions = ({ path, field, ctx }: { readonly path: SchemaFormPath; readonly field: SchemaFormField; readonly ctx: Context }) => {
    const { labels, onProposal, unsaved } = ctx.props
    const failure = unsaved?.[path]
    const proposed = proposedAt(path, ctx)
    return (
        <>
            {failure === undefined ? null : (
                <Decision kind="unsaved" path={path} first={failure.discard} last={failure.retry}>
                    <span className="starci-core-schema-decision-mark"><Icon source={HeroExclamationCircle} usage="text" /></span>
                    {failure.reason}
                </Decision>
            )}
            {proposed === undefined ? null : (
                <Decision
                    kind="proposal"
                    title={labels.proposes}
                    path={path}
                    first={{ label: labels.reject, onPress: () => onProposal?.(path, "reject") }}
                    last={{ label: labels.accept, onPress: () => onProposal?.(path, "accept") }}
                >
                    {kindOf(field) === "choice" ? choiceLabel(field, proposed) : textOf(proposed)}
                </Decision>
            )}
        </>
    )
}

/** One leaf field as a control. On a line of a list (`isOnLine`) its name stands over the first line, and its marker and decisions under the whole line. */
const Control = ({ path, field, title, required, isOnLine = false, ctx }: { readonly path: SchemaFormPath; readonly field: SchemaFormField; readonly title: string; readonly required: boolean; readonly isOnLine?: boolean; readonly ctx: Context }) => {
    const { labels, marks, upload, onUpload, onLeave, unsaved, showMissing = true } = ctx.props
    const kind = kindOf(field)
    const mark = marks?.[path]
    const value = valueAt(ctx.root, path)
    const isMissing = showMissing && ctx.missing.has(path)
    const isWriting = mark === "writing"
    const fieldId = `${ctx.id}-${path}`
    const name = namedWithUnit(field, title)
    const isUnsaved = unsaved?.[path] !== undefined
    const common = {
        label: isOnLine ? name : <LabelWithMarks name={name} mark={mark} labels={labels} />,
        isLabelHidden: isOnLine,
        isRequired: required,
        isReadOnly: isWriting,
        ...(isUnsaved ? { isInvalid: true } : {}),
        ...(isMissing ? { description: <span className="starci-core-schema-missing">{labels.missing}</span> } : field.description === undefined ? {} : { description: field.description }),
    }
    let control: ReactNode
    if (kind === "textarea") {
        control = <Textarea {...common} value={textOf(value)} onValueChange={(next) => ctx.set(path, next)} {...(field.placeholder === undefined ? {} : { placeholder: field.placeholder })} {...(field.maxLength === undefined ? {} : { maxLength: field.maxLength })} />
    } else if (kind === "number") {
        control = (
            <NumberField
                {...common}
                hideSteppers
                value={typeof value === "number" && Number.isFinite(value) ? value : Number.NaN}
                onValueChange={(next) => ctx.set(path, Number.isFinite(next) ? next : undefined)}
                {...(field.minimum === undefined ? {} : { minValue: field.minimum })}
                {...(field.maximum === undefined ? {} : { maxValue: field.maximum })}
                {...(field.placeholder === undefined ? {} : { placeholder: field.placeholder })}
            />
        )
    } else if (kind === "boolean") {
        control = (
            <Switch
                label={title}
                kind="compact"
                description={field.description ?? ""}
                isSelected={value === true}
                isReadOnly={isWriting}
                onSelectedChange={(next) => ctx.set(path, next)}
            />
        )
    } else if (kind === "choice") {
        control = (
            <Select
                {...common}
                options={[...optionsOf(field)]}
                value={isBlank(value) ? null : String(value)}
                onValueChange={(next) => {
                    const chosen = (field.oneOf ?? []).find((choice) => String(choice.const) === next)?.const ?? (field.enum ?? []).find((one) => String(one) === next)
                    ctx.set(path, chosen ?? next ?? undefined)
                }}
                {...(field.placeholder === undefined ? {} : { placeholder: field.placeholder })}
            />
        )
    } else if (kind === "image" || kind === "file" || kind === "images" || kind === "files") {
        const isMany = kind === "images" || kind === "files"
        const isPicture = kind === "image" || kind === "images"
        const accept = field.accept ?? field.items?.accept
        const limit = isMany ? field.maxItems : undefined
        const isFull = limit !== undefined && Array.isArray(value) && value.length >= limit
        const slot: SchemaFormUploadSlot = { path, title, kind: isPicture ? "image" : "file", isMany, ...(limit === undefined ? {} : { maxItems: limit }), ...(accept === undefined ? {} : { accept }), value, onChange: (next) => ctx.set(path, next), isReadOnly: isWriting }
        const guidance = field.description ?? (limit === undefined ? undefined : labels.atMost(limit))
        control = upload !== undefined ? <div className="starci-core-schema-upload" data-grammar-schema-upload={kind}>{upload(slot)}</div> : (
            <FileDropzone
                {...common}
                prompt={labels.uploadPrompt}
                multiple={isMany}
                isDisabled={isFull}
                {...(accept === undefined ? isPicture ? { accept: "image/*" } : {} : { accept })}
                onFilesChange={(files) => onUpload?.(path, files)}
                {...(isMissing || guidance === undefined ? {} : { description: guidance })}
            />
        )
    } else {
        const type: "email" | "tel" | undefined = field.format === "email" ? "email" : field.format === "tel" ? "tel" : undefined
        control = <Input {...common} id={fieldId} name={path} {...(type === undefined ? {} : { kind: type })} value={textOf(value)} onValueChange={(next) => ctx.set(path, next)} {...(field.placeholder === undefined ? {} : { placeholder: field.placeholder })} />
    }
    const fieldState: SchemaFieldState = isWriting ? "writing" : proposedAt(path, ctx) !== undefined ? "proposed" : isMissing ? "missing" : mark === "edited" ? "edited" : "ready"
    // An open list or calendar of the field takes the focus and gives it back: the person is still in the field.
    const leave = (event: FocusEvent<HTMLDivElement>) => {
        const box = event.currentTarget
        if (box.contains(event.relatedTarget) || box.querySelector('[aria-expanded="true"]') !== null) return
        onLeave?.(path)
    }
    return (
        <div
            className="starci-core-schema-field"
            data-grammar-schema-field={path}
            data-grammar-schema-state={fieldState}
            data-grammar-schema-kind={kind}
            {...(isWriting ? { "aria-busy": true } : {})}
            {...(onLeave === undefined ? {} : { onBlur: leave })}
        >
            <SchemaFieldStateScope state={fieldState}>{control}</SchemaFieldStateScope>
            {isOnLine ? null : <Decisions path={path} field={field} ctx={ctx} />}
        </div>
    )
}

/** The words of a list only read reach this many characters each before they stop being chips and stand as numbered lines. */
const CHIP_WORDS = 32

/** A figure with what it counts: its unit, or its name where the schema gives no unit. */
const figureOf = (field: SchemaFormField, key: string, cell: unknown): string => (field.unit === undefined ? `${titleOf(field, key)} ${textOf(cell)}` : `${textOf(cell)} ${field.unit}`)

/** One value of an item in words, or nothing where it holds none. A yes is the name of its field, a no is not said. */
const wordsOf = (field: SchemaFormField, key: string, cell: unknown): string => {
    const kind = kindOf(field)
    if (isBlank(cell) || cell === false) return ""
    if (kind === "boolean") return titleOf(field, key)
    if (kind === "number") return figureOf(field, key, cell)
    return kind === "choice" ? choiceLabel(field, cell) : textOf(cell)
}

/** An item only read: its words, then in the same line what else it says, and the figure that belongs at the end of the line. */
const readItem = (item: SchemaFormField, line: SchemaFormLine | null, row: unknown): { readonly words: string; readonly aside: string; readonly figure: string } => {
    if (kindOf(item) !== "group") return { words: kindOf(item) === "choice" ? choiceLabel(item, row) : textOf(row), aside: "", figure: "" }
    const said = Object.entries(item.properties ?? {}).filter(([key]) => key !== line?.figure).map(([key, child]) => wordsOf(child, key, valueAt(row, key))).filter((text) => text !== "")
    const [words = "", ...rest] = said
    const figure = line === null ? undefined : item.properties?.[line.figure]
    return { words, aside: rest.join(" · "), figure: line === null || figure === undefined ? "" : wordsOf(figure, line.figure, valueAt(row, line.figure)) }
}

const totalOf = (path: SchemaFormPath, meter: SchemaFormMeter, ctx: Context): string => {
    const sum = sumOf(ctx.root, path, meter.valueKey)
    return meter.max === undefined ? meter.reading(sum) : meter.reading(sum, meter.max)
}

/** A list in words: chips where another hand filled it with short ones, else a number, the words and the figure of each item. */
const ReadList = ({ path, field, ctx }: { readonly path: SchemaFormPath; readonly field: SchemaFormField; readonly ctx: Context }) => {
    const value = valueAt(ctx.root, path)
    const rows: readonly unknown[] = Array.isArray(value) ? value : []
    const meter = ctx.props.meters?.[path]
    const item = field.items ?? {}
    const line = lineOf(item)
    if (rows.length === 0) return <span className="starci-core-schema-read-empty">{ctx.props.labels.empty}</span>
    const items = rows.map((row) => readItem(item, line, row))
    if (field.readOnly === true && kindOf(field) === "list" && items.every(({ words }) => words.length <= CHIP_WORDS)) {
        return <ul className="starci-core-schema-read-chips">{items.map(({ words }, index) => <li key={index}><Badge>{words}</Badge></li>)}</ul>
    }
    return (
        <div className="starci-core-schema-read-list">
            <ol className="starci-core-schema-read-items">
                {items.map(({ words, aside, figure }, index) => (
                    <li key={index} className="starci-core-schema-read-item">
                        <span className="starci-core-schema-line-number">{index + 1}</span>
                        <span className="starci-core-schema-read-words">
                            {words}
                            {aside === "" ? null : <span className="starci-core-schema-read-aside">{` · ${aside}`}</span>}
                        </span>
                        {figure === "" ? null : <span className="starci-core-schema-read-figure">{figure}</span>}
                    </li>
                ))}
            </ol>
            {meter === undefined ? null : <span className="starci-core-schema-total">{totalOf(path, meter, ctx)}</span>}
        </div>
    )
}

/** One field in words: the value as text, or the items of a list. */
const ReadValue = ({ path, field, ctx }: { readonly path: SchemaFormPath; readonly field: SchemaFormField; readonly ctx: Context }) => {
    const { labels } = ctx.props
    const kind = kindOf(field)
    const value = valueAt(ctx.root, path)
    if (kind === "rows" || kind === "list") return <ReadList path={path} field={field} ctx={ctx} />
    if (kind === "image" || kind === "file" || kind === "images" || kind === "files") return <span className="starci-core-schema-read-text">{isBlank(value) ? labels.empty : textOf(value)}</span>
    // A yes is the Heroicons check, named by the field's own title (never a typed check mark); a no reads as the empty word.
    if (kind === "boolean") return <span className="starci-core-schema-read-text">{value === true ? <Icon source={HeroCheck} usage="text" ariaLabel={field.title ?? path} /> : labels.empty}</span>
    const text = kind === "choice" ? choiceLabel(field, value) : textOf(value)
    return <span className="starci-core-schema-read-text" data-grammar-schema-empty={isBlank(value) ? "true" : undefined}>{isBlank(value) ? labels.empty : field.unit === undefined || kind !== "number" ? text : `${text} ${field.unit}`}</span>
}

type ItemProps = { readonly at: SchemaFormPath; readonly name: string; readonly item: SchemaFormField; readonly actions: ReactNode; readonly ctx: Context }

/** An item of one text, or of one text and one number, on one line: number, words, figure, commands. On a phone the words of the second kind go under the rest. */
const LineItem = ({ at, index, name, item, line, required, actions, ctx }: ItemProps & { readonly index: number; readonly line: SchemaFormLine | null; readonly required: readonly string[] }) => {
    const { labels, marks } = ctx.props
    const fieldAt = (key: string) => ({ path: joinPath(at, key), field: item.properties?.[key] ?? {}, title: titleOf(item.properties?.[key] ?? {}, key), required: required.includes(key) })
    const words = line === null ? { path: at, field: item, title: name, required: false } : fieldAt(line.words)
    const figure = line === null ? null : fieldAt(line.figure)
    const parts = figure === null ? [words] : [words, figure]
    const mark = marks?.[at] ?? parts.map((part) => marks?.[part.path]).find((one) => one !== undefined)
    const hasNotes = mark !== undefined || parts.some((part) => ctx.props.unsaved?.[part.path] !== undefined || proposedAt(part.path, ctx) !== undefined)
    return (
        <>
            <span className="starci-core-schema-line-number">{index + 1}</span>
            {figure === null ? null : <span className="starci-core-schema-line-item">{name}</span>}
            <div className="starci-core-schema-line-words"><Control {...words} isOnLine ctx={ctx} /></div>
            {figure === null ? null : (
                <div className="starci-core-schema-line-figure">
                    <span className="starci-core-schema-line-name" aria-hidden="true">{namedWithUnit(figure.field, figure.title)}</span>
                    <Control {...figure} isOnLine ctx={ctx} />
                </div>
            )}
            {actions}
            {hasNotes ? (
                <div className="starci-core-schema-line-notes">
                    {mark === undefined ? null : <Mark mark={mark} labels={labels} />}
                    {parts.map((part) => <Decisions key={part.path} path={part.path} field={part.field} ctx={ctx} />)}
                </div>
            ) : null}
        </>
    )
}

/** An item with more to fill than a line holds: its name and commands, then its fields under them. */
const BlockItem = ({ at, name, item, actions, ctx }: ItemProps) => {
    const mark = ctx.props.marks?.[at]
    const columns = Object.values(item.properties ?? {}).map((child) => (["number", "choice", "boolean"].includes(kindOf(child)) ? "narrow" : "wide"))
    return (
        <>
            <span className="starci-core-schema-row-head">
                <span className="starci-core-schema-row-name">{name}</span>
                {mark === undefined ? null : <Mark mark={mark} labels={ctx.props.labels} />}
                {actions}
            </span>
            <div className="starci-core-schema-row-fields" data-grammar-schema-columns={columns.join(" ")}>
                {kindOf(item) === "group" ? <Fields parent={at} schema={item} ctx={ctx} /> : <Node path={at} field={item} title={name} ctx={ctx} />}
            </div>
        </>
    )
}

/** The kinds of a list's own items that a line holds. */
const LINE_KINDS: readonly string[] = ["text", "textarea", "number", "choice"]

/** The characters a figure's box holds on a line; a longer one makes the column wider. */
const FIGURE_CHARACTERS = 5

/** An array of strings or of objects: the items the person adds to and removes, and orders where the app says so. */
const Rows = ({ path, field, title, ctx }: { readonly path: SchemaFormPath; readonly field: SchemaFormField; readonly title: string; readonly ctx: Context }) => {
    const { labels, onRemove } = ctx.props
    const item = field.items ?? { type: "string" as const }
    const rows = valueAt(ctx.root, path)
    const list: readonly unknown[] = Array.isArray(rows) ? rows : []
    const meter = ctx.props.meters?.[path]
    const name = item.title ?? field.itemLabel ?? field.items?.itemLabel ?? title
    const itemName = (index: number) => `${field.itemLabel ?? name} ${String(index + 1)}`
    const atMax = field.maxItems !== undefined && list.length >= field.maxItems
    const line = lineOf(item)
    const isLines = line !== null || LINE_KINDS.includes(kindOf(item))
    const isReorderable = field.isReorderable === true
    const replace = (next: readonly unknown[]) => ctx.set(path, next)
    const move = (from: number, to: number) => {
        const next = [...list]
        const [picked] = next.splice(from, 1)
        next.splice(to, 0, picked)
        replace(next)
    }
    const actionsOf = (index: number) => (
        <span className="starci-core-schema-row-actions">
            {isReorderable ? (
                <>
                    <IconButton variant="link" label={labels.moveUp(itemName(index))} source={HeroArrowUp} isDisabled={index === 0} onPress={() => move(index, index - 1)} />
                    <IconButton variant="link" label={labels.moveDown(itemName(index))} source={HeroArrowDown} isDisabled={index === list.length - 1} onPress={() => move(index, index + 1)} />
                </>
            ) : null}
            <IconButton
                variant="link"
                label={labels.remove(itemName(index))}
                source={HeroTrash}
                onPress={() => (onRemove === undefined ? replace(list.filter((_item, other) => other !== index)) : onRemove(joinPath(path, index)))}
            />
        </span>
    )
    const isLongFigure = line !== null && list.some((row) => textOf(valueAt(row, line.figure)).length > FIGURE_CHARACTERS)
    const headOf = (key: string) => {
        const child = item.properties?.[key] ?? {}
        return <span>{namedWithUnit(child, titleOf(child, key))}{item.required?.includes(key) === true ? <span className="starci-core-field-required">*</span> : null}</span>
    }
    const sum = meter === undefined ? 0 : sumOf(ctx.root, path, meter.valueKey)
    return (
        <div
            className="starci-core-schema-rows"
            data-grammar-schema-rows={path}
            data-grammar-schema-items={line !== null ? "figure" : isLines ? "line" : "block"}
            {...(isReorderable ? { "data-grammar-schema-reorder": "true" } : {})}
            {...(isLongFigure ? { "data-grammar-schema-figure": "long" } : {})}
        >
            <div className="starci-core-schema-rows-head">
                <span className="starci-core-schema-rows-title">{title}</span>
            </div>
            {list.length === 0 ? null : (
                <div className="starci-core-schema-rows-body">
                    {/* The names stand once over the first line; each control still carries its own for a screen reader. */}
                    {line === null ? null : <div className="starci-core-schema-line-head" aria-hidden="true">{headOf(line.words)}{headOf(line.figure)}</div>}
                    <ol className="starci-core-schema-row-list">
                        {list.map((_row, index) => {
                            const at = joinPath(path, index)
                            const mark = ctx.props.marks?.[at]
                            const shared = { at, name: itemName(index), item, actions: actionsOf(index), ctx }
                            return (
                                <li key={index} className={isLines ? "starci-core-schema-line" : "starci-core-schema-row"} data-grammar-schema-row={at} data-grammar-schema-state={mark}>
                                    {isLines ? <LineItem {...shared} index={index} line={line} required={item.required ?? []} /> : <BlockItem {...shared} />}
                                </li>
                            )
                        })}
                    </ol>
                </div>
            )}
            <div className="starci-core-schema-rows-foot">
                <Button isDisabled={atMax} onPress={() => replace([...list, emptyOf(item) ?? ""])}>
                    {field.addLabel ?? `+ ${name}`}
                </Button>
                {field.maxItems === undefined ? null : <span className="starci-core-schema-rows-limit">{labels.atMost(field.maxItems)}</span>}
                {meter === undefined || meter.max !== undefined ? null : <span className="starci-core-schema-total">{meter.reading(sum)}</span>}
            </div>
            {meter?.max === undefined ? null : (
                <div className="starci-core-schema-meter">
                    <Meter label={meter.name} value={Math.min(sum, meter.max)} maxValue={meter.max} valueLabel={meter.reading(sum, meter.max)} tone={sum > meter.max ? "negative" : "foreground"} />
                </div>
            )}
        </div>
    )
}

/** One node of the tree: a group of fields, an array, a value in words (read-only, or a field another hand fills) or a control. */
const Node = ({ path, field, title, required = false, isGiven = false, ctx }: { readonly path: SchemaFormPath; readonly field: SchemaFormField; readonly title: string; readonly required?: boolean; readonly isGiven?: boolean; readonly ctx: Context }) => {
    const kind = kindOf(field)
    const isRead = isGiven || field.readOnly === true
    const open = !isRead && ctx.isEditable(path)
    if (kind === "group") {
        return (
            <fieldset className="starci-core-schema-group" data-grammar-schema-group={path}>
                <legend className="starci-core-schema-group-title">{title}</legend>
                <Fields parent={path} schema={field} isGiven={isRead} ctx={ctx} />
            </fieldset>
        )
    }
    if (!open) {
        return (
            <div className="starci-core-schema-read" data-grammar-schema-read={path}>
                <span className="starci-core-schema-read-title">{title}</span>
                <ReadValue path={path} field={field} ctx={ctx} />
            </div>
        )
    }
    if (kind === "rows" || kind === "list") return <Rows path={path} field={field} title={title} ctx={ctx} />
    return <Control path={path} field={field} title={title} required={required} ctx={ctx} />
}

/** The properties of an object, each as its node; `isGiven`: another hand fills them all, so they are only read. */
const Fields = ({ parent, schema, isGiven = false, ctx }: { readonly parent: SchemaFormPath; readonly schema: SchemaFormField; readonly isGiven?: boolean; readonly ctx: Context }) => (
    <>
        {Object.entries(schema.properties ?? {}).map(([key, child]) => (
            <Node key={key} path={joinPath(parent, key)} field={child} title={titleOf(child, key)} required={schema.required?.includes(key) === true} isGiven={isGiven} ctx={ctx} />
        ))}
    </>
)

/**
 * Use when a schema gives the fields, or a person and an agent fill them together; not to ask a yes for written facts: `ApprovalCard`.
 *
 * A form drawn from a schema (a zod schema through `z.toJSONSchema`, or a JSON Schema written by hand): one control per field by its kind (a line, several lines, a number, a switch, a
 * choice, one or several images or files in an upload slot, a list the person adds to, removes from and, where the app says so, reorders), the label over the control, and the states of
 * a form that is filled by two hands: a field the person edited carries "You edited" so the agent leaves it alone; a field the agent is writing is read-only and says so; a field the
 * agent proposes a change to shows the new words with Reject and Accept under it; a value the app could not save says why, with the two ways out; a required field left empty says it is
 * needed. An item of one text, or of one text and one number, stands on one line. `layout="kv"` with `readOnly` is the card of facts with `editable` fields left as controls. The form
 * keeps no copy of the value: it hands the whole new value to `onChange`, and every word is the app's.
 */
export const SchemaForm = (props: SchemaFormProps) => {
    const { label, schema, value, onChange, readOnly = false, editable = [], layout = "form", isLoading: ownLoading } = props
    const isLoading = useIsLoading(ownLoading)
    const id = useId()
    const missing = new Set(schemaFormMissing(schema, value))
    const ctx: Context = {
        id,
        root: value,
        props,
        missing,
        set: (path, next) => {
            const updated = withValueAt(value, path, next)
            onChange((updated ?? {}) as SchemaFormValue, { path })
        },
        isEditable: (path) => !readOnly || editable.some((open) => path === open || path.startsWith(`${open}.`)),
    }
    return (
        <div
            id={id}
            role="group"
            aria-label={label}
            data-tier="frame"
            data-component="SchemaForm"
            className="starci-core-schema-form"
            data-layout={layout}
            {...(readOnly ? { "data-grammar-readonly": "true" } : {})}
            {...(isLoading ? { "aria-busy": true } : {})}
        >
            <LoadingScope isLoading={isLoading}>
                <Fields parent="" schema={schema} ctx={ctx} />
            </LoadingScope>
        </div>
    )
}

