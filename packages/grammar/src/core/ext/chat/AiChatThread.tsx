"use client"

import {
    AssistantRuntimeProvider,
    MessagePrimitive,
    ThreadPrimitive,
    useExternalStoreRuntime,
    useThreadViewport,
    useThreadViewportStore,
    type AppendMessage,
    type TextMessagePartProps,
    type ToolCallMessagePartProps,
} from "@assistant-ui/react"
import { createContext, useContext, useId, useMemo, type ReactNode } from "react"
import { ComposerScope } from "../../composerContext.js"
import { Textarea } from "../../branch/Textarea/index.js"
import { IconButton } from "../../leaf/IconButton/index.js"
import { Text } from "../../leaf/Text/index.js"
import { MessageBubble } from "../../composite/MessageBubble/index.js"
import { DEFAULT_AI_CHAT_LATEST, isEmptyMessage, lastAssistantId, sendableText, textOfMessage, toolCallsById, toThreadMessage } from "./model.js"
import { AiChatAssistantMark, AiChatEmpty, AiChatJumpToLatest, AiChatMessageActions, AiChatPreviewCard, AiChatSource, AiChatText, AiChatThinking, AiChatToolCard, AiChatUserText } from "./parts.js"
import type { AiChatAssistantAvatar, AiChatLabels, AiChatMessage, AiChatPart, AiChatThreadProps } from "./types.js"

type ToolCallPart = Extract<AiChatPart, { type: "tool-call" }>

/** What the drawing of a message reads beside assistant-ui's state: the app's own messages, tool calls and words. */
type ThreadScope = {
    readonly byId: ReadonlyMap<string, AiChatMessage>
    readonly tools: ReadonlyMap<string, ToolCallPart>
    readonly labels: AiChatLabels
    readonly isRunning: boolean
    readonly retryId: string | null
    readonly retry: () => void
    readonly assistantAvatar: AiChatAssistantAvatar | undefined
}

const ThreadScopeContext = createContext<ThreadScope | null>(null)

const useThreadScope = (): ThreadScope => {
    const scope = useContext(ThreadScopeContext)
    if (scope === null) throw new Error("AiChatThread: a message is drawn outside its thread")
    return scope
}

/** The words of a text part, as assistant-ui streams them: each new token re-renders the growing text. */
const TextPart = ({ text }: TextMessagePartProps) => <AiChatText text={text} copy={useThreadScope().labels.copy} />

/** A tool call, drawn from the app's own part (its title and status) when it has one, else from what assistant-ui carries. */
const ToolPart = ({ toolCallId, toolName, args, result, isError }: ToolCallMessagePartProps) => {
    const { tools, labels } = useThreadScope()
    const part: ToolCallPart = tools.get(toolCallId) ?? {
        type: "tool-call", toolCallId, toolName, title: toolName, args: { ...args }, ...(result === undefined ? {} : { result }), status: isError === true ? "error" : result === undefined ? "running" : "done",
    }
    return <AiChatToolCard part={part} labels={labels} />
}

const PART_COMPONENTS = { Text: TextPart, tools: { Fallback: ToolPart } }

/** The reader's turn: the neutral soft bubble at the end side (no accent fill). */
const UserTurn = ({ message }: { readonly message: AiChatMessage | undefined }) => (
    <MessagePrimitive.Root className="starci-ai-chat-turn" data-grammar-ai-chat-role="user">
        <MessageBubble side="outgoing" body={<AiChatUserText text={message === undefined ? "" : textOfMessage(message)} />} />
        {message?.source === undefined ? null : <AiChatSource text={message.source} side="end" />}
    </MessagePrimitive.Root>
)

/**
 * An assistant turn: plain words across the column (no bubble), its tool calls in order, the thinking mark while it has nothing yet, and under
 * it copy and, on the last one, retry.
 */
const AssistantTurn = ({ id, message, isLast }: { readonly id: string; readonly message: AiChatMessage | undefined; readonly isLast: boolean }) => {
    const { labels, isRunning, retryId, retry, assistantAvatar } = useThreadScope()
    const isStreaming = isLast && isRunning
    const thinking = isStreaming && isEmptyMessage(message)
    const text = message === undefined ? "" : textOfMessage(message)
    return (
        <MessagePrimitive.Root className="starci-ai-chat-turn" data-grammar-ai-chat-role="assistant" {...(message?.status === undefined ? {} : { "data-grammar-ai-chat-status": message.status })}>
            {assistantAvatar === undefined ? null : <AiChatAssistantMark avatar={assistantAvatar} />}
            <div className="starci-ai-chat-body">
                <div className="starci-ai-chat-answer">
                    <MessagePrimitive.Parts components={PART_COMPONENTS} />
                    {thinking ? <AiChatThinking label={labels.thinking} /> : null}
                </div>
                {message?.source === undefined ? null : <AiChatSource text={message.source} side="start" />}
                {isStreaming ? null : <AiChatMessageActions text={text} labels={labels} onRetry={retryId === id ? retry : undefined} />}
            </div>
        </MessagePrimitive.Root>
    )
}

/** Shown while the reader is scrolled up from the newest message; it scrolls the viewport back down. */
const JumpToLatest = ({ label }: { readonly label: string }) => {
    const isAtBottom = useThreadViewport((state) => state.isAtBottom)
    const store = useThreadViewportStore()
    if (isAtBottom) return null
    return <AiChatJumpToLatest label={label} onPress={() => store.getState().scrollToBottom({ behavior: "smooth" })} />
}

const appendedText = (message: AppendMessage): string =>
    message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n")

/**
 * Use when one reader talks with one AI assistant; not for people talking together: `ChatFrame` with `MessageBubble`.
 *
 * EXT - `AiChatThread` (`@starci/grammar/core/ext/chat`): a whole chat with an assistant, the way Claude and Codex draw one. Built on
 * assistant-ui's headless primitives over its EXTERNAL STORE runtime (`useExternalStoreRuntime`): the app owns the messages and the run, and
 * every send, stop and retry goes through the runtime to the app's callbacks; assistant-ui keeps the viewport (it follows a streaming answer
 * while the reader is at the foot and stops when the reader scrolls up). Everything it draws is Grammar: the reader's turns are neutral soft
 * `MessageBubble`s at the end side, an assistant turn is plain markdown across a centred reading column (the core's `Markdown`, fences in the
 * code palette), a tool call is a folded row with its status mark, the proposed result a card whose approve is the region's one primary, and
 * the composer is one bordered box (the core Textarea, Enter sends, Shift+Enter breaks the line, 1 to 6 lines, and a foot row with the hint and the send), the send turning into stop while an
 * answer runs. The frame is the chat frame: head, thread and composer on the one white ground, hairlines between them, only the thread scrolls.
 */
export const AiChatThread = ({ messages, isRunning, draft, onDraftChange, onSend, onStop, onRetry, preview, onApprove, onRevise, labels, header, assistantAvatar, afterMessages, composerHint, disabled = false }: AiChatThreadProps) => {
    const composerId = `ai-chat-composer-${useId()}`
    const byId = useMemo(() => new Map(messages.map((message) => [message.id, message])), [messages])
    const tools = useMemo(() => toolCallsById(messages), [messages])
    const retryId = onRetry === undefined || isRunning ? null : lastAssistantId(messages)
    const runtime = useExternalStoreRuntime<AiChatMessage>({
        messages,
        isRunning,
        isDisabled: disabled,
        convertMessage: toThreadMessage,
        onNew: async (message) => { await onSend(appendedText(message)) },
        ...(onStop === undefined ? {} : { onCancel: async () => { onStop() } }),
        ...(onRetry === undefined ? {} : { onReload: async () => { onRetry() } }),
    })
    const retry = () => {
        const index = messages.findIndex((message) => message.id === retryId)
        runtime.thread.startRun({ parentId: index > 0 ? messages[index - 1]?.id ?? null : null })
    }
    const scope = useMemo<ThreadScope>(() => ({ byId, tools, labels, isRunning, retryId, retry, assistantAvatar }), [byId, tools, labels, isRunning, retryId, runtime, assistantAvatar])
    const send = () => {
        const text = sendableText(draft, isRunning, disabled)
        if (text === null) return
        // A press on the key takes the focus, and the key then goes disabled or becomes stop: the reader stays in the field.
        document.getElementById(composerId)?.focus({ preventScroll: true })
        runtime.thread.append({ role: "user", content: [{ type: "text", text }] })
    }
    const stop = () => { runtime.thread.cancelRun() }
    const revise = () => {
        onRevise?.()
        const composer = typeof document === "undefined" ? null : document.getElementById(composerId)
        if (composer instanceof HTMLTextAreaElement) composer.focus()
    }
    const canStop = isRunning && onStop !== undefined
    const renderMessage = ({ message }: { readonly message: { readonly id: string; readonly role: string; readonly isLast: boolean } }): ReactNode =>
        message.role === "user"
            ? <UserTurn message={byId.get(message.id)} />
            : <AssistantTurn id={message.id} message={byId.get(message.id)} isLast={message.isLast} />
    return (
        <AssistantRuntimeProvider runtime={runtime}>
            <ThreadScopeContext.Provider value={scope}>
                <ThreadPrimitive.Root
                    className="starci-ai-chat"
                    data-component="AiChatThread"
                    data-tier="ext"
                    data-grammar-ai-chat-running={isRunning ? "true" : "false"}
                >
                    {header === undefined || header === null ? null : <div className="starci-ai-chat-head">{header}</div>}
                    <ThreadPrimitive.Viewport className="starci-ai-chat-viewport" data-grammar-ai-chat-viewport="true">
                        <div className="starci-ai-chat-column" aria-busy={isRunning}>
                            {messages.length === 0 && !isRunning && labels.empty !== undefined ? <AiChatEmpty message={labels.empty} /> : null}
                            <ThreadPrimitive.Messages>{renderMessage}</ThreadPrimitive.Messages>
                            {preview === undefined || preview === null ? null : <AiChatPreviewCard preview={preview} onApprove={onApprove} onRevise={onRevise === undefined ? undefined : revise} />}
                            {afterMessages === undefined || afterMessages === null ? null : <div className="starci-ai-chat-after" data-grammar-ai-chat-after="true">{afterMessages}</div>}
                        </div>
                        <JumpToLatest label={labels.latest ?? DEFAULT_AI_CHAT_LATEST} />
                    </ThreadPrimitive.Viewport>
                    <div className="starci-ai-chat-composer">
                        <div className="starci-ai-chat-column">
                            <div className="starci-ai-chat-box" data-grammar-ai-chat-box="true">
                                <ComposerScope>
                                    <Textarea
                                        id={composerId}
                                        label={labels.placeholder}
                                        isLabelHidden
                                        placeholder={labels.placeholder}
                                        value={draft}
                                        onValueChange={onDraftChange}
                                        onSubmitShortcut={send}
                                        isReadOnly={disabled}
                                    />
                                </ComposerScope>
                                <div className="starci-ai-chat-box-foot">
                                    {canStop
                                        ? <IconButton glyph="stop" variant="primary" label={labels.stop} onPress={stop} />
                                        : <IconButton glyph="send" variant="primary" label={labels.send} onPress={send} isDisabled={disabled || isRunning || draft.trim() === ""} />}
                                </div>
                            </div>
                            {composerHint === undefined ? null : <div className="starci-ai-chat-hint"><Text role="caption" tone="muted" as="span">{composerHint}</Text></div>}
                        </div>
                    </div>
                </ThreadPrimitive.Root>
            </ThreadScopeContext.Provider>
        </AssistantRuntimeProvider>
    )
}
