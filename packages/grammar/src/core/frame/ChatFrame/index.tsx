"use client"

import { Children, useCallback, useRef, type ReactNode, type Ref } from "react"
import { VerticalScrollRegionPart } from "../VerticalScrollRegion/index.js"
import { ErrorView, type ErrorData } from "../../loadingState.js"
import { LoadingScope, useIsLoading } from "../../regionScope.js"
import { ChatThreadContext } from "../../hostContexts.js"
import { SurfaceNesting } from "../../surfaceContext.js"
import { useRegisterDrawerChat } from "../../outgoingBubbleContext.js"
import { usePageChrome } from "../../paneContext.js"
import { Stand } from "../../standingContext.js"

type ChatFrameBase = {
    /** The thread's accessible name (its `role="log"` region). */
    readonly label: string
    /**
     * Who the reader talks to: a `PaneHeader` (mark = Avatar, title = name, status, description = context line), and for a customer chat the owner row beneath it,
     * in one zone with no inner divider. `null` where the host already names the talk (the bar of a phone page): no band is drawn, and the thread begins at the top.
     */
    readonly header: ReactNode
    /** The thread: `MessageBubble`s and day `Divider`s, oldest first. */
    readonly children?: ReactNode
    /**
     * What the thread shows while it holds no message (an `EmptyState` or `EmptyNotice`). With no message and this given, it stands in the middle of the thread,
     * on both axes; a thread with messages never draws it. The first read is `isLoading`, never this.
     */
    readonly empty?: ReactNode
    /** The element that scrolls (the thread), for jump-to-message. */
    readonly scrollRef?: Ref<HTMLDivElement>
    /** The first read of the thread has no data yet: the thread draws its loading structure. */
    readonly isLoading?: boolean
    /** The read failed: this takes the place of the thread's messages. Loading comes first, then error. */
    readonly error?: ErrorData
    /**
     * `"reading"` for a talk on a wide surface: the frame stays full width while what the head holds, the thread and the footer stand in one centred reading
     * column, and a short talk begins under the head and grows down (a long one still opens at its newest message and follows it). An `empty` that is more than one
     * `EmptyNotice` (a first visit) also begins under the head, at the column's width. Omitted, the column is the frame and a short talk stands at the foot.
     */
    readonly column?: "reading"
}

/** A talk the reader writes in. */
type ChatFrameWithFooter = ChatFrameBase & {
    /** The composer. Omitted, the frame draws no footer and no line above it. A suggested answer to a customer fills the composer and waits to be sent: a wrong price or date cannot be taken back. */
    readonly footer?: ReactNode
    readonly decision?: never
}

/** A talk that waits for the reader's word on something. */
type ChatFrameWithDecision = ChatFrameBase & {
    readonly footer?: never
    /**
     * The decision the talk waits for, in place of a box to write in: a line that says what is decided and its Buttons. It stands on a ground of its own, edge to edge, and in
     * Core its quiet Buttons are white on it.
     */
    readonly decision: ReactNode
}

export type ChatFrameProps = ChatFrameWithFooter | ChatFrameWithDecision

/** How near the foot (px) a reader counts as reading the newest message, so a new one keeps the thread at the foot. */
const FOOT_SLACK = 48

/** Hands one element to the caller's ref (a callback or an object). */
const assignRef = (ref: Ref<HTMLDivElement> | undefined, element: HTMLDivElement | null): void => {
    if (typeof ref === "function") ref(element)
    else if (ref !== null && ref !== undefined) (ref as { current: HTMLDivElement | null }).current = element
}

/**
 * A thread opens at its newest message and follows new ones, except while it shows `empty`: that is read from its beginning. Otherwise: on mount the scroller goes to its foot, and whenever its content grows while the reader was at the foot it goes there again; a reader who scrolled up stays where they are. */
const useFollowNewest = (scrollRef: Ref<HTMLDivElement> | undefined, isEmpty: boolean) => {
    const observer = useRef<ResizeObserver | null>(null)
    return useCallback((element: HTMLDivElement | null) => {
        assignRef(scrollRef, element)
        observer.current?.disconnect()
        observer.current = null
        if (element === null) return
        if (isEmpty) {
            element.scrollTop = 0
            return
        }
        let atFoot = true
        const toFoot = () => { element.scrollTop = element.scrollHeight }
        element.addEventListener("scroll", () => { atFoot = element.scrollHeight - element.scrollTop - element.clientHeight <= FOOT_SLACK }, { passive: true })
        toFoot()
        if (typeof ResizeObserver === "undefined") return
        observer.current = new ResizeObserver(() => { if (atFoot) toFoot() })
        observer.current.observe(element)
        const content = element.firstElementChild
        if (content !== null) observer.current.observe(content)
    }, [scrollRef, isEmpty])
}

/**
 * Use when people talk together, on a pane (`Pane content="chat"`), a `Drawer` body or a section with a height; not when one reader talks with an assistant: `AiChatThread`.
 *
 * The one chat frame, on any host (a `Pane content="chat"` of a PaneGrid, a `Drawer` body, a page `Section`): the header zone (who the reader talks to), one 1px
 * full-width line, the thread (the only scroller, on the one white ground, opening at the newest message and following new ones while the reader is at the foot), one
 * 1px full-width line, then the footer zone (omitted with its line when neither `footer` nor `decision` is given). Nothing else in the frame draws a divider. The frame fills the
 * height its host gives it.
 */
export const ChatFrame = ({ label, header, children: messages, empty, footer, decision, scrollRef, isLoading: ownLoading, error, column }: ChatFrameProps) => {
    useRegisterDrawerChat()
    const isLoading = useIsLoading(ownLoading)
    const pageChrome = usePageChrome()
    const isEmpty = !isLoading && error === undefined && empty !== undefined && Children.toArray(messages).length === 0
    const threadRef = useFollowNewest(scrollRef, isEmpty)
    const content = !isLoading && error !== undefined ? <ErrorView error={error} /> : isEmpty ? empty : <LoadingScope isLoading={isLoading}>{messages}</LoadingScope>
    return (
        <SurfaceNesting host="chat">
            <div
                {...(pageChrome?.chrome === "standard" ? { "data-grammar-in-standard-page": "true" } : {})}
                className="starci-core-chat-frame"
                data-component="ChatFrame"
                data-tier="frame"
                data-grammar-chat-footer={footer === undefined && decision === undefined ? "false" : "true"}
                data-grammar-chat-column={column}
                aria-busy={isLoading ? true : undefined}
            >
                {Children.toArray(header).length === 0 ? null : <div className="starci-core-chat-frame-header" data-grammar-chat-zone="header">{header}</div>}
                <VerticalScrollRegionPart
                    aria-label={label}
                    className="starci-core-chat-frame-thread"
                    data-grammar-chat-zone="thread"
                    data-grammar-loading-region={isLoading ? "true" : undefined}
                    isScrollable
                    role="log"
                    ref={threadRef}
                >
                    <div className="starci-core-chat-frame-thread-content" data-grammar-chat-empty={isEmpty ? "true" : undefined}>
                        <ChatThreadContext.Provider value={true}>{content}</ChatThreadContext.Provider>
                    </div>
                </VerticalScrollRegionPart>
                {footer === undefined ? null : <div className="starci-core-chat-frame-footer" data-grammar-chat-zone="footer">{footer}</div>}
                {decision === undefined ? null : <div className="starci-core-chat-frame-footer" data-grammar-chat-zone="footer" data-grammar-chat-decision="true"><Stand isOnFill>{decision}</Stand></div>}
            </div>
        </SurfaceNesting>
    )
}
