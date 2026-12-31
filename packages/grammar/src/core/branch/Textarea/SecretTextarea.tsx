"use client"

import { useFieldVariant } from "../../collectionItem.js"
import { TextArea as HeroTextArea, TextField as HeroTextField } from "@heroui/react"
import { useId, useRef, useState, type CSSProperties, type ClipboardEvent, type DragEvent } from "react"
import { IconButton } from "../../leaf/IconButton/index.js"
import { HeroEye, HeroEyeSlash } from "../../leaf/Icon/heroicons.js"
import { FieldDescription, FieldErrorText, FieldLabel, vendorFieldProps } from "../../leaf/Field/index.js"
import { DEFAULT_BLOCK_ROWS, type SecretTextareaProps } from "./index.js"

const DOT = "•"
/** What the page holds in place of a hidden value: always this many dots, so not even its length is told. */
const HIDDEN = DOT.repeat(12)
/** More characters than this in one input were not typed: a phone's keyboard can put the clipboard in without a paste event. */
const LONGEST_TYPED = 24

const oneLineEnd = (text: string) => text.replace(/\r\n?/g, "\n")

/**
 * A secret of several lines (`Textarea kind="secret"`). While it is hidden the value is in the app's state and nowhere in the page, so a copy, a screen reader and the
 * browser's form memory have nothing to take; covering a value that stands there would leave it to all three. The hidden value is one whole:
 * a paste or a drop replaces it, deleting any of it empties the field, a stray key changes nothing.
 */
export const SecretTextarea = ({
    kind: _kind,
    id,
    placeholder,
    value,
    rows = DEFAULT_BLOCK_ROWS,
    revealLabel,
    hideLabel,
    onValueChange,
    onBlur,
    onPaste,
    autoFocus = false,
    ...field
}: Omit<SecretTextareaProps, "isLoading">) => {
    const fieldVariant = useFieldVariant()
    const generatedId = useId()
    const [isRevealed, setIsRevealed] = useState(false)
    const [isTyping, setIsTyping] = useState(false)
    const isInserting = useRef(false)
    const isShown = isRevealed || isTyping
    const isHidden = value !== "" && !isShown

    const hide = () => {
        setIsRevealed(false)
        setIsTyping(false)
    }

    /** What was inserted in one go is hidden at once; what is typed by hand stays in sight until the field is left. */
    const take = (next: string) => {
        if (isInserting.current || next.length - (isHidden ? 0 : value.length) > LONGEST_TYPED) hide()
        else if (!isRevealed) setIsTyping(next !== "")
        isInserting.current = false
        onValueChange(next)
    }

    const change = (next: string) => {
        if (!isHidden) return take(next)
        const dots = next.split(DOT).length - 1
        if (dots === 0) take(next)
        else if (dots < HIDDEN.length) onValueChange("")
    }

    const insert = (event: ClipboardEvent<HTMLTextAreaElement> | DragEvent<HTMLTextAreaElement>, data: DataTransfer) => {
        if (event.defaultPrevented) return
        const text = oneLineEnd(data.getData("text"))
        if (text === "") return
        isInserting.current = true
        if (!isHidden) return
        event.preventDefault()
        take(text)
    }

    const keepInside = (event: ClipboardEvent<HTMLTextAreaElement> | DragEvent<HTMLTextAreaElement>) => {
        if (isHidden) event.preventDefault()
    }

    return (
        <HeroTextField
            data-tier="branch"
            data-component="Textarea"
            className="starci-core-field starci-core-textarea"
            fullWidth
            {...vendorFieldProps(field)}
            value={isHidden ? HIDDEN : value}
            onChange={change}
        >
            <FieldLabel isHidden={field.isLabelHidden} isRequired={field.isRequired}>{field.label}</FieldLabel>
            <div className="starci-core-textarea-anchor">
                <div className="starci-core-textarea-box" data-grammar-textarea-secret={isHidden ? "hidden" : "shown"}>
                    <HeroTextArea variant={fieldVariant}
                        id={id ?? `textarea-${generatedId}`}
                        rows={rows}
                        style={{ "--_textarea-rows": rows } as CSSProperties}
                        {...(placeholder === undefined ? {} : { placeholder })}
                        className="starci-core-textarea-control"
                        data-grammar-field-control="true"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        {...(autoFocus ? { autoFocus: true } : {})}
                        onCopy={keepInside}
                        onCut={keepInside}
                        onDragStart={keepInside}
                        onPaste={(event) => {
                            onPaste?.(event)
                            insert(event, event.clipboardData)
                        }}
                        onDrop={(event) => insert(event, event.dataTransfer)}
                        onBlur={() => {
                            isInserting.current = false
                            setIsTyping(false)
                            onBlur?.()
                        }}
                    />
                    <span className="starci-core-textarea-reveal">
                        <IconButton
                            variant="link"
                            part="field-action"
                            label={isShown ? hideLabel : revealLabel}
                            source={isShown ? HeroEyeSlash : HeroEye}
                            isDisabled={field.isDisabled === true}
                            isActive={isShown}
                            onPress={() => {
                                setIsTyping(false)
                                setIsRevealed(!isShown)
                            }}
                        />
                    </span>
                </div>
            </div>
            <FieldDescription>{field.description}</FieldDescription>
            <FieldErrorText>{field.errorMessage}</FieldErrorText>
        </HeroTextField>
    )
}
