/** Where the pickers find what they offer: the app's searches, each given what was typed after its trigger. */
export type NoteEditorSources = {
    /** After `[[`: the notes whose title matches. The pick inserts `[[doc:<id>|<label>]]`. */
    readonly notes?: (query: string) => Promise<ReadonlyArray<{ readonly id: string; readonly label: string; readonly hint?: string }>>
    /** After `@`: the records whose name matches. The pick inserts `@[record:<typeKey>/<id>|<label>]`. */
    readonly records?: (query: string) => Promise<ReadonlyArray<{ readonly typeKey: string; readonly id: string; readonly label: string; readonly hint?: string }>>
    /** After `#`: the tags that match. The pick inserts `#tag`. */
    readonly tags?: (query: string) => Promise<ReadonlyArray<string>>
}

/** The words a picker shows when its search finds nothing. */
export type NoteEditorPickerLabels = {
    readonly notesEmpty?: string
    readonly recordsEmpty?: string
    readonly tagsEmpty?: string
}
