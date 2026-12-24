import type { KeyboardEvent } from "react"

/** The inputs a person types one line into; a search, a date, a check and a picker keep Enter for themselves. */
const LINE_INPUT = ["text", "email", "url", "tel", "password", "number"].map((type) => `input[type="${type}"]`).join(",") + ",input:not([type])"

/** The dialog's one main command, as drawn now; none while it is locked or busy, so Enter never sends twice nor past a reason. */
const commitOf = (dialog: Element): HTMLButtonElement | null => {
    const found = dialog.querySelectorAll<HTMLButtonElement>('.starci-core-overlay-footer button[data-grammar-variant="primary"]')
    const only = found.length === 1 ? found.item(0) : null
    return only === null || only.disabled || only.getAttribute("aria-disabled") === "true" || only.dataset.actionPending === "true" ? null : only
}

/**
 * Enter in the only field of a dialog presses the dialog's main command, as a one-field form does. It stays out of the way of a real form (which submits itself), a
 * dialog with a second typed field or a text of several lines, a picker's own Enter, a word still being composed (a Vietnamese or Japanese keyboard) and a held key.
 */
export const commitOnEnter = (event: KeyboardEvent<HTMLElement>): void => {
    const field = event.target
    if (event.key !== "Enter" || event.defaultPrevented || event.repeat || event.nativeEvent.isComposing || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return
    const body = event.currentTarget
    if (!(field instanceof HTMLInputElement) || !body.contains(field) || !field.matches(LINE_INPUT) || field.readOnly || field.getAttribute("role") === "combobox" || field.closest("form") !== null) return
    if (body.querySelectorAll(`${LINE_INPUT},textarea,[contenteditable="true"]`).length !== 1) return
    const dialog = body.closest('[data-component="Dialog"]')
    if (dialog === null || commitOf(dialog) === null) return
    // after this key's own work: a number field takes its value on Enter, and the command must see it
    setTimeout(() => { commitOf(dialog)?.click() }, 0)
}
