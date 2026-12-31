"use client"

import { useId, useLayoutEffect, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent } from "react"
import { withRegionLoading } from "../../../core/regionScope.js"
import { Button } from "../../../core/leaf/Button/index.js"
import { TextAction } from "../../../core/leaf/TextAction/index.js"
import { VisuallyHidden } from "../../../core/leaf/VisuallyHidden/index.js"
import { Input } from "../../../core/branch/Input/index.js"
import { RadioGroup } from "../../../core/composite/RadioGroup/index.js"
import type { NoChildren } from "../../../core/tier.js"

/** A ready line the reader can send with one press. */
export type ReplyTrayReply = {
    readonly id: string
    readonly label: string
    /** The one decision of the view: at most one reply carries it. */
    readonly isPrimary?: boolean
}

/** One answer of a question. */
export type ReplyTrayChoice = {
    readonly id: string
    readonly label: string
    /** Tried and not right: it stays, dashed and struck through, and cannot be chosen again. */
    readonly isWrong?: boolean
}

/** Every word the tray says on its own. The app gives its language; the defaults are English. */
export type ReplyTrayLabels = {
    /** Default "Write your own". */
    readonly compose?: string
    /** Default "Suggestions". */
    readonly suggestions?: string
    /** The field's name. Default "Message". */
    readonly message?: string
    /** Default "Send". */
    readonly send?: string
    /** Default "Stop". */
    readonly stop?: string
    /** Read after a wrong choice. Default "not right". */
    readonly wrong?: string
}

type ReplyTrayMode =
    | {
        readonly mode: "replies"
        /** What the lines answer ("Quick reply"). */
        readonly label: string
        readonly replies: ReadonlyArray<ReplyTrayReply>
        readonly onReply: (id: string) => void
        /** Given, a key leads to the field (the app then sets `mode="compose"`). */
        readonly onCompose?: () => void
    }
    | {
        readonly mode: "choices"
        /** The group's name ("Choose an answer"). The question itself stands in a `SpeechBubble` in the thread. */
        readonly label: string
        /** Where the reader is, already formatted ("Question 3 of 5"). */
        readonly progress?: string
        readonly choices: ReadonlyArray<ReplyTrayChoice>
        /** A press, Space or Enter on a choice answers; the arrow keys only move between them. */
        readonly onChoose: (id: string) => void
    }
    | {
        readonly mode: "compose"
        readonly placeholder?: string
        /** The draft, kept by the app. A press never empties it: the app takes the words away when the send is answered, and leaves them when it failed. */
        readonly value: string
        readonly onValueChange: (value: string) => void
        /** The draft without the space round it. */
        readonly onSend: (text: string) => void
        /** A send runs: its key is pending and Enter sends nothing; the field keeps its words. */
        readonly isPending?: boolean
        /** Given, a key leads back to the ready lines. */
        readonly onSuggestions?: () => void
    }
    | {
        readonly mode: "stop"
        /** What is running ("Step 3 of 4"). The steps themselves are a `Journey` in the thread. */
        readonly label: string
        readonly onStop: () => void
    }

export type ReplyTrayProps = NoChildren & {
    readonly labels?: ReplyTrayLabels
    /** What the tray holds is not known yet; never a send that runs. */
    readonly isLoading?: boolean
} & ReplyTrayMode

const Replies = ({ label, replies, onReply, onCompose, labels }: Extract<ReplyTrayProps, { mode: "replies" }>) => {
    const title = useId()
    return (
        <div className="starci-offset-pop-tray-group" role="group" aria-labelledby={title}>
            <div className="starci-offset-pop-tray-head">
                <span id={title} className="starci-offset-pop-tray-title">{label}</span>
                {onCompose === undefined ? null : <TextAction onPress={onCompose}>{labels?.compose ?? "Write your own"}</TextAction>}
            </div>
            <div className="starci-offset-pop-tray-replies">
                {replies.map((reply) => (
                    <Button key={reply.id} variant={reply.isPrimary === true ? "primary" : "border"} width="wrap" onPress={() => onReply(reply.id)}>{reply.label}</Button>
                ))}
            </div>
        </div>
    )
}

const Choices = ({ label, progress, choices, onChoose, labels }: Extract<ReplyTrayProps, { mode: "choices" }>) => {
    const [picked, setPicked] = useState<string | null>(null)
    const value = choices.some((choice) => choice.id === picked && choice.isWrong !== true) ? picked : null
    const radioOf = (target: EventTarget | null): HTMLInputElement | null => target instanceof HTMLInputElement && target.type === "radio" && !target.disabled ? target : null
    // The radio group's arrow keys select without a click, so a click is a press (or Space on an unchosen radio). A press lands on the radio's label.
    const answering = useRef(false)
    const answerByPress = (event: MouseEvent<HTMLDivElement>) => {
        const target = event.target instanceof Element ? event.target.closest("label, input") : null
        const radio = radioOf(target instanceof HTMLLabelElement ? target.control ?? target.querySelector("input") : target)
        if (radio === null || answering.current) return
        // A label's click may be followed by the radio's own: one press is one answer.
        answering.current = true
        setTimeout(() => { answering.current = false })
        onChoose(radio.value)
    }
    // A choice already selected (by the arrow keys) fires no click: Enter or Space answers it.
    const answerByKey = (event: KeyboardEvent<HTMLDivElement>) => {
        const radio = radioOf(event.target)
        if (radio === null || (event.key !== "Enter" && !(event.key === " " && radio.checked))) return
        event.preventDefault()
        onChoose(radio.value)
    }
    return (
        <div className="starci-offset-pop-tray-group" onClickCapture={answerByPress} onKeyDownCapture={answerByKey}>
            <RadioGroup
                label={label}
                {...(progress === undefined ? {} : { description: progress })}
                appearance="plain"
                value={value}
                onValueChange={setPicked}
                options={choices.map((choice) => ({
                    value: choice.id,
                    isDisabled: choice.isWrong === true,
                    label: choice.isWrong === true ? (
                        <>
                            <span className="starci-offset-pop-tray-struck">{choice.label}</span>
                            <VisuallyHidden>{`, ${labels?.wrong ?? "not right"}`}</VisuallyHidden>
                        </>
                    ) : choice.label,
                }))}
            />
        </div>
    )
}

const Compose = ({ placeholder, value, onValueChange, onSend, isPending = false, onSuggestions, labels }: Extract<ReplyTrayProps, { mode: "compose" }>) => {
    const id = useId()
    const send = (event: FormEvent) => {
        event.preventDefault()
        const text = value.trim()
        if (text === "" || isPending) return
        // A press on the key takes the focus, and a pending key loses it to the page: the reader stays in the field.
        document.getElementById(id)?.focus({ preventScroll: true })
        onSend(text)
    }
    return (
        <div className="starci-offset-pop-tray-group">
            {onSuggestions === undefined ? null : (
                <div className="starci-offset-pop-tray-head" data-grammar-tray-head="end">
                    <TextAction onPress={onSuggestions}>{labels?.suggestions ?? "Suggestions"}</TextAction>
                </div>
            )}
            <form className="starci-offset-pop-tray-compose" onSubmit={send}>
                <Input id={id} name="message" label={labels?.message ?? "Message"} isLabelHidden autoComplete="off" value={value} onValueChange={onValueChange} {...(placeholder === undefined ? {} : { placeholder })} />
                <Button variant="primary" type="submit" isPending={isPending}>{labels?.send ?? "Send"}</Button>
            </form>
        </div>
    )
}

const signatureOf = (props: ReplyTrayProps): string => {
    if (props.mode === "replies") return `replies ${props.replies.map((reply) => reply.id).join(" ")}`
    if (props.mode === "choices") return `choices ${props.choices.map((choice) => `${choice.id}${choice.isWrong === true ? "!" : ""}`).join(" ")}`
    return props.mode
}

/** The tray changes what it holds under the reader's thumb; a keyboard reader who was in it stays in it. */
const useKeepFocus = (signature: string) => {
    const root = useRef<HTMLDivElement>(null)
    const held = useRef(false)
    const useSafeLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect
    useSafeLayoutEffect(() => {
        const element = root.current
        if (element === null || !held.current) return
        const active = document.activeElement
        if (active !== null && element.contains(active) && !active.matches(":disabled")) return
        element.querySelector<HTMLElement>("button:not(:disabled), input:not(:disabled)")?.focus({ preventScroll: true })
    }, [signature])
    return {
        ref: root,
        onFocus: () => { held.current = true },
        onBlur: (event: { readonly relatedTarget: EventTarget | null }) => {
            if (event.relatedTarget instanceof Node && root.current?.contains(event.relatedTarget) !== true) held.current = false
        },
    }
}

const ReplyTrayInner = (props: ReplyTrayProps) => {
    const focus = useKeepFocus(signatureOf(props))
    const isLoading = props.isLoading === true
    return (
        <div
            className="starci-offset-pop-tray"
            data-component="ReplyTray"
            data-tier="branch"
            data-grammar-tray-mode={props.mode}
            {...(isLoading ? { "data-grammar-skeleton": "true", "aria-hidden": true } : {})}
            {...focus}
        >
            {isLoading ? (
                <div className="starci-offset-pop-tray-replies">
                    <span className="starci-offset-pop-tray-ghost" />
                    <span className="starci-offset-pop-tray-ghost" />
                </div>
            ) : props.mode === "replies" ? <Replies {...props} /> : props.mode === "choices" ? <Choices {...props} /> : props.mode === "compose" ? <Compose {...props} /> : (
                <div className="starci-offset-pop-tray-group">
                    <span className="starci-offset-pop-tray-title" role="status">{props.label}</span>
                    <Button width="fill" onPress={props.onStop}>{props.labels?.stop ?? "Stop"}</Button>
                </div>
            )}
        </div>
    )
}

/**
 * BRANCH - `ReplyTray` (Offset Pop): where the reader answers, at the foot of a `ChatFrame`, under the thumb, instead of keys or rows in the thread that
 * scroll away. `replies` are ready lines sent with one press, `choices` the answers of a question (a radio group), `compose` free talk, `stop` the one way
 * out of running work.
 * Use when the reader answers inside a chat; not when there is no chat: a `Cluster` of `border` Buttons.
 */
export const ReplyTray = withRegionLoading(ReplyTrayInner)
