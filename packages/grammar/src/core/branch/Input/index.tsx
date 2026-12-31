"use client"

import { useFieldVariant } from "../../collectionItem.js"
import { withRegionLoading } from "../../regionScope.js"
import { FieldDescription, FieldSkeletonScope, type FieldSizeProps } from "../../leaf/Field/index.js"
import { HeroCheckCircle, HeroDocumentDuplicate, HeroEye, HeroEyeSlash } from "../../leaf/Icon/heroicons.js"
import { useEffect, useState, type ClipboardEvent, type ComponentType, type ReactNode } from "react"
import {
    ErrorMessage as HeroErrorMessage,
    Input as HeroInput,
    InputGroup as HeroInputGroup,
    Label as HeroLabel,
    TextField as HeroTextField,
} from "@heroui/react"
import { useSchemaFieldState } from "../../schemaFieldContext.js"
import type { NoChildren } from "../../tier.js"
import { IconButton } from "../../leaf/IconButton/index.js"
import type { IconSource } from "../../leaf/Icon/index.js"

export type InputKind = "email" | "tel" | "password" | "newPassword" | "code" | "text"

type InputIcon = ComponentType<{ readonly className?: string; readonly "aria-hidden"?: "true" }>

/** An app's field icon as the icon button's glyph: decorative, the button's label names the action. */
const asIconSource = (Glyph: InputIcon): IconSource => {
    const Source = (props: { readonly className?: string }) => <Glyph aria-hidden="true" {...(props.className === undefined ? {} : { className: props.className })} />
    return Source
}

export type InputProps = NoChildren & FieldSizeProps & {
    readonly id: string
    readonly name: string
    readonly label: ReactNode
    /** Keeps the label as the accessible name but hides it visually (a row of inputs that label themselves by position). */
    readonly isLabelHidden?: boolean
    /** In a `Grid kind="form"` (`FormGrid`): `full` makes the field stand alone on its own row across every column. The control itself ignores it. */
    readonly span?: "full"
    readonly kind?: InputKind
    /**
     * The browser's autofill hint (the HTML `autocomplete` token), over the one `kind` implies: `kind="text"` says `off` and `password` says
     * `current-password`. A login form names its fields so a password manager fills them: `autoComplete="username"` on the account field
     * (`kind="text"`), `autoComplete="current-password"` on the password (the `password` kind already says it), `new-password` on a new one
     * (`newPassword`), `one-time-code` on a code. Absent, the `kind`'s own hint stands. The `kind` still decides the `type` and the `inputMode`.
     */
    readonly autoComplete?: string
    readonly placeholder?: string
    readonly defaultValue?: string
    readonly value?: string
    /** Standing guidance under the control, like `description` on every other field. It joins the input's accessible description. */
    readonly description?: ReactNode
    readonly errorMessage?: ReactNode
    readonly isInvalid?: boolean
    readonly isDisabled?: boolean
    readonly isRequired?: boolean
    readonly isLoading?: boolean
    /** The value can be focused, selected and copied but not changed (unlike `isDisabled`, it stays at full contrast). */
    readonly isReadOnly?: boolean
    /**
     * Adds a copy action inside the field, at its end (after the reveal toggle of a secret), that copies the current value;
     * needs `copyLabel` (its accessible name). The action is an icon, like `CopyField`'s: `copyIcon` (default Heroicons `document-duplicate`), then `copiedIcon`
     * (default Heroicons `check-circle`) for a moment after a successful copy.
     */
    readonly isCopyable?: boolean
    readonly copyLabel?: string
    /** Announced (and shown, without `copiedIcon`) on the copy action for a moment after a successful copy. */
    readonly copiedLabel?: string
    readonly copyIcon?: InputIcon
    readonly copiedIcon?: InputIcon
    /** Called with the copied value after it reached the clipboard. */
    readonly onCopy?: (value: string) => void
    /**
     * The accessible names of a secret field's toggle: the toggle is the eye icon
     * (`revealIcon`, default Heroicons `eye`) and, while the value shows, the crossed eye (`hideIcon`, default Heroicons `eye-slash`); the words are never drawn.
     */
    readonly revealLabel?: string
    readonly hideLabel?: string
    readonly revealIcon?: InputIcon
    readonly hideIcon?: InputIcon
    readonly onValueChange?: (value: string) => void
    /** Focus left the input itself (not an in-field action). Forwarded to the underlying input. */
    readonly onBlur?: () => void
    /** The native paste event of the input, before the value changes; `preventDefault()` keeps the vendor from inserting. */
    readonly onPaste?: (event: ClipboardEvent<HTMLInputElement>) => void
    /** Focuses the input when it mounts (a row that was just added, a drawer that just opened). */
    readonly autoFocus?: boolean
}

const KINDS = {
    email: { type: "email", autoComplete: "email", inputMode: "email" },
    tel: { type: "tel", autoComplete: "tel", inputMode: "tel" },
    password: { type: "password", autoComplete: "current-password", inputMode: "text" },
    newPassword: { type: "password", autoComplete: "new-password", inputMode: "text" },
    code: { type: "text", autoComplete: "one-time-code", inputMode: "numeric" },
    text: { type: "text", autoComplete: "off", inputMode: "text" },
} as const

/**
 * Core ownership boundary for label, guidance, control state, and validation copy.
 *
 * Layout: the field is HeroUI's TextField anatomy, a grid of label, control box, description and error in that order. The
 * description and the error sit under the control and reserve no space until they exist, so showing or clearing either
 * moves nothing above it: the control box keeps its position and height. A row that puts a trailing action beside the
 * field (an input and a Delete button) aligns that action to the control box, not to the whole field:
 * `[data-grammar-input-control="true"]` is the control box (the input and its in-field actions). Give the row
 * `align-items: start` and offset the action by the label above the box, so a description or an error never shifts it.
 */
/**
 * Skeleton parity: `isLoading` draws `FieldSkeletonScope` in place of the control: the label, the control box and the
 * description as inert Skeleton shapes, so the loading field keeps the ready box.
 */
const InputInner = ({ isLoading = false, ...props }: InputProps) => isLoading
    ? <FieldSkeletonScope component="Input" field={props} control={{ kind: "field" }} />
    : <InputControl {...props} />

const InputControl = ({
    id,
    name,
    label,
    isLabelHidden = false,
    kind: kindName = "text",
    autoComplete,
    placeholder,
    defaultValue,
    value,
    description,
    errorMessage,
    isInvalid = false,
    isDisabled = false,
    isRequired = false,
    isReadOnly = false,
    isCopyable = false,
    copyLabel,
    copiedLabel,
    copyIcon: CopyIcon = HeroDocumentDuplicate,
    copiedIcon: CopiedIcon = HeroCheckCircle,
    onCopy,
    revealLabel,
    hideLabel,
    revealIcon: RevealIcon = HeroEye,
    hideIcon: HideIcon = HeroEyeSlash,
    onValueChange,
    onBlur,
    onPaste,
    autoFocus = false,
}: Omit<InputProps, "isLoading">) => {
    const fieldVariant = useFieldVariant()
    const [isRevealed, setIsRevealed] = useState(false)
    const kind = KINDS[kindName]
    const isSecret = kindName === "password" || kindName === "newPassword"
    const invalid = isInvalid || errorMessage != null
    const toggleLabel = isRevealed ? hideLabel : revealLabel
    const ToggleIcon = isRevealed ? HideIcon : RevealIcon
    const [isCopied, setIsCopied] = useState(false)
    const canCopy = isCopyable && copyLabel !== undefined
    const canReveal = isSecret && toggleLabel !== undefined
    const copyName = isCopied && copiedLabel !== undefined ? copiedLabel : copyLabel
    const CopyGlyph = isCopied ? CopiedIcon : CopyIcon
    useEffect(() => {
        if (!isCopied) return
        const timer = setTimeout(() => setIsCopied(false), 2000)
        return () => clearTimeout(timer)
    }, [isCopied])

    /**
     * Copies what the control holds now (controlled or not); when the clipboard is refused, the value is selected instead.
     * The control is found by its id because the vendor input does not forward a ref.
     */
    const copy = async () => {
        const field = document.getElementById(id)
        const control = field instanceof HTMLInputElement ? field : null
        const current = control?.value ?? value ?? ""
        try {
            await navigator.clipboard.writeText(current)
            setIsCopied(true)
            onCopy?.(current)
        } catch {
            control?.select()
        }
    }

    const schemaState = useSchemaFieldState()
    const schemaAttrs = schemaState === null ? {} : { "data-grammar-schema-state": schemaState }
    return (
        <HeroTextField
            data-tier="branch"
            data-component="Input"
            fullWidth
            isInvalid={invalid}
            isDisabled={isDisabled}
            isRequired={isRequired}
            isReadOnly={isReadOnly}
            {...(value === undefined
                ? defaultValue === undefined ? {} : { defaultValue }
                : { value })}
            onChange={(next: string) => onValueChange?.(next)}
            data-grammar-readonly={isReadOnly ? "true" : "false"}
            className="starci-core-input"
        >
            <HeroLabel
                className={isLabelHidden ? "starci-core-field-label starci-core-form-label--screen-reader" : "starci-core-field-label"}
                data-grammar-field-label="true"
            >
                {label}
            </HeroLabel>
            <div
                className="starci-core-input-control"
                data-grammar-input-control="true"
                data-reveal={canReveal ? "true" : "false"}
                data-copyable={canCopy ? "true" : "false"}
            >
                {canReveal || canCopy ? (
                    <HeroInputGroup variant={fieldVariant} fullWidth>
                        <HeroInputGroup.Input
                            id={id}
                            name={name}
                            type={isSecret && isRevealed ? "text" : kind.type}
                            autoComplete={autoComplete ?? kind.autoComplete}
                            inputMode={kind.inputMode}
                            {...(placeholder === undefined ? {} : { placeholder })}
                            className="starci-core-input-field"
                            {...schemaAttrs}
                            {...(autoFocus ? { autoFocus: true } : {})}
                            {...(onBlur === undefined ? {} : { onBlur: () => onBlur() })}
                            {...(onPaste === undefined ? {} : { onPaste })}
                        />
                        <HeroInputGroup.Suffix className="starci-core-input-actions">
                            {canReveal ? (
                                <IconButton
                                    variant="link"
                                    part="field-action"
                                    label={toggleLabel}
                                    source={asIconSource(ToggleIcon)}
                                    isDisabled={isDisabled}
                                    isActive={isRevealed}
                                    onPress={() => setIsRevealed((current) => !current)}
                                />
                            ) : null}
                            {canCopy && copyName !== undefined ? (
                                <IconButton
                                    variant="link"
                                    part="field-action"
                                    label={copyName}
                                    source={asIconSource(CopyGlyph)}
                                    isDisabled={isDisabled}
                                    onPress={() => void copy()}
                                />
                            ) : null}
                            <span className="starci-core-input-live" aria-live="polite">{isCopied ? copiedLabel ?? "" : ""}</span>
                        </HeroInputGroup.Suffix>
                    </HeroInputGroup>
                ) : (
                    <HeroInput variant={fieldVariant}
                        id={id}
                        name={name}
                        type={kind.type}
                        autoComplete={autoComplete ?? kind.autoComplete}
                        inputMode={kind.inputMode}
                        {...(placeholder === undefined ? {} : { placeholder })}
                        fullWidth
                        className="starci-core-input-field"
                        {...schemaAttrs}
                        {...(autoFocus ? { autoFocus: true } : {})}
                        {...(onBlur === undefined ? {} : { onBlur: () => onBlur() })}
                        {...(onPaste === undefined ? {} : { onPaste })}
                    />
                )}
            </div>
            <FieldDescription>{description}</FieldDescription>
            {errorMessage == null ? null : <HeroErrorMessage className="starci-core-input-error">{errorMessage}</HeroErrorMessage>}
        </HeroTextField>
    )
}

/**
 * Core ownership boundary for label, guidance, control state, and validation copy.
 *
 * Layout: the field is HeroUI's TextField anatomy, a grid of label, control box, description and error in that order. The
 * description and the error sit under the control and reserve no space until they exist, so showing or clearing either
 * moves nothing above it: the control box keeps its position and height. A row that puts a trailing action beside the
 * field (an input and a Delete button) aligns that action to the control box, not to the whole field:
 * `[data-grammar-input-control="true"]` is the control box (the input and its in-field actions). Give the row
 * `align-items: start` and offset the action by the label above the box, so a description or an error never shifts it.
 */
/**
 * Skeleton parity: `isLoading` draws `FieldSkeletonScope` in place of the control: the label, the control box and the
 * description as inert Skeleton shapes, so the loading field keeps the ready box.
 * Use for one line of typed text; not several lines: `Textarea`; a secret to copy: `CopyField`; a search: `SearchField`.
 */
export const Input = withRegionLoading(InputInner)
