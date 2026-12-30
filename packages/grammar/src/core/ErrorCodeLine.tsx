"use client"

import { useCopyText } from "./copyText.js"
import { IconButton } from "./leaf/IconButton/index.js"
import { HeroDocumentDuplicate } from "./leaf/Icon/heroicons.js"
import { Text } from "./leaf/Text/index.js"

/** The code of a failure, for the person who asks for help with it: shown quietly and copied by its button. */
export type ErrorCode = {
    /** The word before it, in the app's language ("Error code"). */
    readonly label: string
    readonly value: string
    readonly copyLabel: string
    readonly copiedLabel: string
    readonly copyErrorLabel: string
}

/** The last line of a failed state: the word, the code, and its copy button. */
export const ErrorCodeLine = ({ code }: { readonly code: ErrorCode }) => {
    const [state, copy] = useCopyText(code.value)
    return (
        <div className="starci-core-notice-code" data-grammar-notice-code="true">
            <Text role="body" tone="muted">{code.label} {code.value}</Text>
            <IconButton source={HeroDocumentDuplicate} label={state === "copied" ? code.copiedLabel : code.copyLabel} variant="link" onPress={copy} />
            <span role="status" className="starci-core-nav-visually-hidden">{state === "copied" ? code.copiedLabel : state === "failed" ? code.copyErrorLabel : ""}</span>
        </div>
    )
}
