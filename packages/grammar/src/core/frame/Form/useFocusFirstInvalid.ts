"use client"

import { useEffect, useRef } from "react"

/** What a field in error carries: the vendor's state, Grammar's own, and the control's `aria-invalid`. */
const IN_ERROR = '[aria-invalid="true"], [data-invalid="true"], [data-grammar-invalid="true"]'
/** What can take the focus inside a field in error, or the field itself. */
const FOCUSABLE = 'input:not([type="hidden"]), textarea, select, button, [role="spinbutton"], [tabindex="0"]'

/** The first control of the first field in error, in reading order; a hidden or closed one is passed over. */
const firstInvalidControl = (form: HTMLFormElement): HTMLElement | undefined => {
    for (const field of form.querySelectorAll<HTMLElement>(IN_ERROR)) {
        const candidates = field.matches(FOCUSABLE) ? [field] : [...field.querySelectorAll<HTMLElement>(FOCUSABLE)]
        const control = candidates.find((one) => !one.matches(':disabled, [tabindex="-1"]') && one.closest('[aria-hidden="true"], [hidden], [inert]') === null)
        if (control !== undefined) return control
    }
    return undefined
}

/**
 * After a submit that leaves fields in error, the focus goes to the first of them, once. The errors may come from the app, at once or after its
 * request: the form watches its own subtree until one shows. The reader's next key, pointer or typing ends the watch, so it never moves the
 * focus under their hands. Returns the call that arms it, made on each submit.
 */
export const useFocusFirstInvalid = (): ((form: HTMLFormElement) => void) => {
    const stop = useRef<() => void>(() => undefined)
    useEffect(() => () => stop.current(), [])
    return (form) => {
        stop.current()
        let frame = 0
        const events = ["keydown", "pointerdown", "input"] as const
        const end = () => {
            cancelAnimationFrame(frame)
            observer.disconnect()
            for (const name of events) form.ownerDocument.removeEventListener(name, end, true)
        }
        // A frame later, so the app's render has landed; while the submit is in flight the old errors are not yet its answer.
        const look = () => {
            cancelAnimationFrame(frame)
            frame = requestAnimationFrame(() => {
                if (form.getAttribute("data-grammar-pending") === "true") return
                const control = firstInvalidControl(form)
                if (control === undefined) return
                end()
                control.focus()
            })
        }
        const observer = new MutationObserver(look)
        observer.observe(form, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-invalid", "data-invalid", "data-grammar-invalid", "data-grammar-pending"] })
        stop.current = end
        look()
        // Armed after this event: the key or press that submitted is not the reader's next one.
        setTimeout(() => { for (const name of events) if (stop.current === end) form.ownerDocument.addEventListener(name, end, { capture: true, once: true }) }, 0)
    }
}
