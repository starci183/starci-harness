"use client"

import { useCopyText } from "../../copyText.js"
import { Button } from "../../leaf/Button/index.js"

type CopyActionProps = {
    /** The text written to the clipboard. */
    readonly code: string
    readonly copyLabel: string
    readonly copiedLabel: string
    readonly copyErrorLabel: string
}

/** The Copy command in the header of a fenced code block: a neutral `sm` Button; the result is announced politely. */
export const CopyAction = (props: CopyActionProps) => {
    const [state, copy] = useCopyText(props.code)
    return (
        <>
            <Button variant="border" onPress={copy}>{state === "copied" ? props.copiedLabel : props.copyLabel}</Button>
            <span role="status" className="starci-core-nav-visually-hidden">{state === "copied" ? props.copiedLabel : state === "failed" ? props.copyErrorLabel : ""}</span>
        </>
    )
}
