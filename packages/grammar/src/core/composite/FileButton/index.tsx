"use client"

import { useId, useRef } from "react"
import { useIsLoading } from "../../regionScope.js"
import { Button } from "../../leaf/Button/index.js"
import { IconButton } from "../../leaf/IconButton/index.js"
import { type IconSource } from "../../leaf/Icon/index.js"
import { Text } from "../../leaf/Text/index.js"
import type { NoChildren } from "../../tier.js"

type FileButtonMark =
    | {
        /** A visible word for the picker ("Upload image"): the control is then a neutral `sm` Button with the word alone. The button-icon law: an icon stands only on a primary md or lg Button, never on sm, so this form draws none. */
        readonly text: string
        /** Ignored with `text` (0.36.2: optional): a text button carries no icon. */
        readonly source?: IconSource
    }
    | {
        readonly text?: undefined
        /** The glyph of the glyph-only control; its identity is the app's, as for `IconButton`. Required without `text`. */
        readonly source: IconSource
    }

export type FileButtonProps = NoChildren & FileButtonMark & {
    /** Required accessible name for the control ("Attach a file"). */
    readonly label: string
    /** Native `accept` list, e.g. `image/*,.pdf`. A hint to the picker, not a security check. */
    readonly accept?: string
    readonly multiple?: boolean
    /** Guidance under the control ("PNG, JPEG or WebP, up to 2 MB"), its `aria-describedby`. */
    readonly description?: string
    /** The refusal of the last pick ("Only PNG, JPEG or WebP"), danger tone under the control, announced; it replaces `description`. */
    readonly errorMessage?: string
    readonly isDisabled?: boolean
    /** Unresolved: the control draws as the geometry of the ready button (a Skeleton), nothing opens and no input exists. A loading region tells it too. */
    readonly isLoading?: boolean
    /** The files the reader picked. Upload, size checks and previews are the app's. */
    readonly onFilesChange: (files: Array<File>) => void
}

/**
 * Use when picking a file is one action among others (a composer, a toolbar); not when the reader aims a file at an area: `Dropzone`.
 *
 * The control that opens the browser's file picker, as large as an `IconButton` (it is one, over a native file input). For a place
 * that takes a file as one action among others (a composer, a toolbar, a row); a drop area the reader aims a file at is
 * `FileDropzone`. The input is the browser's, so picking, the dialog and the files are native; it is cleared after each pick, so
 * choosing the same file twice still reports it.
 */
export const FileButton = ({ label, source, accept, multiple = false, text, description, errorMessage, isDisabled = false, isLoading: own, onFilesChange }: FileButtonProps) => {
    const input = useRef<HTMLInputElement>(null)
    const noteId = useId()
    const isLoading = useIsLoading(own)
    const note = errorMessage ?? description
    const control = isLoading
        ? text === undefined
            ? <IconButton source={source as IconSource} label={label} variant="border" isLoading />
            : <Button variant="border" isLoading>{text}</Button>
        : text === undefined
            ? <IconButton source={source as IconSource} label={label} variant="border" isDisabled={isDisabled} onPress={() => input.current?.click()} />
            : <Button variant="border" isDisabled={isDisabled} aria-label={label} onPress={() => input.current?.click()} {...(note === undefined ? {} : { "aria-describedby": noteId })}>{text}</Button>
    return (
        <span className="starci-core-file-button" data-tier="composite" data-component="FileButton" {...(isLoading ? { "data-loading": "true" } : {})} {...(note === undefined ? {} : { "data-grammar-file-button-note": errorMessage === undefined ? "description" : "error" })}>
            {control}
            {isLoading ? null : (
                <input
                    ref={input}
                    hidden
                    type="file"
                    tabIndex={-1}
                    {...(accept === undefined ? {} : { accept })}
                    multiple={multiple}
                    disabled={isDisabled}
                    onChange={(event) => {
                        const files = Array.from(event.currentTarget.files ?? [])
                        event.currentTarget.value = ""
                        if (files.length > 0) onFilesChange(files)
                    }}
                />
            )}
            {note === undefined ? null : (
                <span id={noteId} className="starci-core-file-button-note" data-tone={errorMessage === undefined ? "muted" : "danger"} {...(errorMessage === undefined ? {} : { role: "alert" })}>
                    {isLoading ? <Text role="caption" isLoading>{note}</Text> : note}
                </span>
            )}
        </span>
    )
}
