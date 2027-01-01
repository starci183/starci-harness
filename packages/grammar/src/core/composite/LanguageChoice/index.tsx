"use client"

import { TextAction } from "../../leaf/TextAction/index.js"
import type { NoChildren } from "../../tier.js"

export type LanguageChoiceOption = {
    /** The language's tag ("vi", "en"); its name is marked with it, so a screen reader says the name as its own speakers do. */
    readonly id: string
    /** The language's name in that language ("Tiếng Việt", "English"). */
    readonly label: string
}

export type LanguageChoiceProps = NoChildren & {
    /** What the row is, for a screen reader, in the page's language ("Language"). */
    readonly label: string
    readonly options: ReadonlyArray<LanguageChoiceOption>
    /** The language the page is in. */
    readonly selectedId: string
    /** Called with another language's id; a press on the one in use calls nothing. */
    readonly onChoose: (id: string) => void
}

/**
 * Use when a page before the app lets its reader change the language in place: the `footer` of a centred `EntryFrame`; not inside the app: a `DropdownMenu` or a `Select` in its settings.
 *
 * The names of the languages as words in a row, 16 apart: the one in use in the ink, the others muted and pressed like a `TextAction`.
 */
export const LanguageChoice = ({ label, options, selectedId, onChoose }: LanguageChoiceProps) => (
    <div role="group" aria-label={label} className="starci-core-language-choice" data-component="LanguageChoice" data-tier="composite">
        {options.map((option) => {
            const isCurrent = option.id === selectedId
            return (
                <span key={option.id} lang={option.id} className="starci-core-language-choice-name">
                    <TextAction appearance="muted" isCurrent={isCurrent} {...(isCurrent ? {} : { onPress: () => onChoose(option.id) })}>{option.label}</TextAction>
                </span>
            )
        })}
    </div>
)
