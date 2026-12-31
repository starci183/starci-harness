"use client"

import { Form as HeroForm } from "@heroui/react"
import type { FormEvent, ReactNode } from "react"
import { fieldPresentationState } from "../../leaf/Field/index.js"
import { LoadingScope, useIsLoading } from "../../regionScope.js"
import { useFocusFirstInvalid } from "./useFocusFirstInvalid.js"

/** Server-side errors keyed by field `name`; each named control shows its own. */
export type FormValidationErrors = Readonly<Record<string, string | ReadonlyArray<string>>>

export type FormProps = {
    readonly children: ReactNode
    /** Accessible name; gives the form the `form` landmark role. */
    readonly label?: string
    readonly id?: string
    /**
     * Client submit. The browser navigation is prevented and the values arrive as `FormData`.
     * Omit it and pass `action` for a native submit.
     */
    readonly onSubmit?: (data: FormData, event: FormEvent<HTMLFormElement>) => void
    readonly onReset?: () => void
    readonly action?: string
    readonly method?: "get" | "post"
    readonly validationErrors?: FormValidationErrors
    /**
     * `native` (default) blocks submit and focuses the first invalid control; `aria` marks controls
     * invalid in real time and lets the submit through for the app to decide.
     */
    readonly validationBehavior?: "native" | "aria"
    /** A submit is in flight: the form announces busy and ignores another submit. */
    readonly isPending?: boolean
    /** The whole form is closed for input: wraps the fields in a disabled fieldset and refuses submit. */
    readonly isDisabled?: boolean
    /** How the form's controls are arranged: stacked vertically (default) or in a single wrapping inline row (e.g. email + submit). */
    readonly layout?: "stack" | "inline"
    /** The values are still arriving: every control in the form draws as the geometry of its ready box, inert, with its label kept (a region's flag is inherited). */
    readonly isLoading?: boolean
}

/**
 * Use when the app writes the fields itself and the reader sends them once; not when a schema gives the fields: `SchemaForm`.
 *
 * The form boundary. Controls inside validate on submit (native constraint validation, required
 * values, and any `validationErrors` from the server matched by field name) and show the message in
 * their own error slot; the first invalid control receives focus. So does it when the app validates (`errorMessage` or
 * `validationErrors` after `onSubmit`): after that submit, once, never while typing.
 */
export const Form = ({
    children,
    label,
    id,
    onSubmit,
    onReset,
    action,
    method,
    validationErrors,
    validationBehavior = "native",
    isPending = false,
    isDisabled = false,
    layout = "stack",
    isLoading: ownLoading,
}: FormProps) => {
    const isLoading = useIsLoading(ownLoading)
    const focusFirstInvalid = useFocusFirstInvalid()
    const errors = validationErrors === undefined
        ? undefined
        : Object.fromEntries(Object.entries(validationErrors).map(([key, value]) => [key, typeof value === "string" ? value : [...value]]))
    const body = <LoadingScope isLoading={isLoading}>{children}</LoadingScope>

    return (
        <HeroForm
            data-tier="frame"
            data-component="Form"
            data-grammar-pending={isPending ? "true" : "false"}
            data-grammar-disabled={isDisabled ? "true" : "false"}
            data-grammar-form-layout={layout}
            data-grammar-field-state={fieldPresentationState({ isPending, isDisabled })}
            className="starci-core-form"
            validationBehavior={validationBehavior}
            {...(label === undefined ? {} : { "aria-label": label })}
            {...(id === undefined ? {} : { id })}
            {...(action === undefined ? {} : { action })}
            {...(method === undefined ? {} : { method })}
            {...(errors === undefined ? {} : { validationErrors: errors })}
            {...(isPending || isLoading ? { "aria-busy": true } : {})}
            {...(isLoading ? { "data-grammar-loading-region": "true" } : {})}
            {...(onReset === undefined ? {} : { onReset: () => onReset() })}
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
                if (isPending || isDisabled) {
                    event.preventDefault()
                    return
                }
                if (onSubmit === undefined) return
                event.preventDefault()
                focusFirstInvalid(event.currentTarget)
                onSubmit(new FormData(event.currentTarget), event)
            }}
        >
            {isDisabled ? <fieldset className="starci-core-form-fieldset" disabled>{body}</fieldset> : body}
        </HeroForm>
    )
}
