# AI chat: AiChatThread (`@starci/grammar/core/ext/chat`)

Contract: [AI chat](../../grammar/contract.md#ai-chat). Library: assistant-ui (`@assistant-ui/react`), an optional peer pinned in `contexts/stack/pins.yaml`: an app that shows the chat installs it. How it is drawn: [core](../../grammar/core/look.md#conversation),
[offset-pop](../../grammar/offset-pop/look.md#conversation).

## Job
A whole chat with an assistant: the reader asks, the assistant answers in streaming markdown, calls tools, and proposes a final result the reader approves or keeps revising. Apps take EVERY assistant chat page with it: never `@assistant-ui/react` imported directly (`DNA-COMMON-NO-GRAPH-OR-MOTION-LIBRARY`), never a hand-built thread of
bubbles and a composer for an assistant. A chat between people stays `MessageBubble` in a `ChatFrame`.

A grammar without `AiChatThread` says in its README what it uses instead ([offset-pop](../../grammar/offset-pop/README.md#only-here-and-not-here)).

## Choose

Which component: [pick/talk/message-bubble.thread](../pick/talk/message-bubble.thread.yaml) `message-bubble.choose.thread`.

## API
Import it from the ext, and `@starci/grammar/core/ext/chat.css` after the Grammar's styles.

- The app owns the conversation: `messages` (`{ id, role: "user" | "assistant", parts, status?, createdAt? }`, a part is `{ type: "text", text }` in markdown or `{ type: "tool-call", toolCallId, toolName, title, args, result?, status }`) and `isRunning`. A streamed answer is the app growing the last text part.
- `onSend(text)`: the app appends the reader's turn and starts the run. `onStop`: without it the send action stays disabled while a run goes. `onRetry`: on the last assistant turn while nothing runs.
- `preview` (`{ title, rows: [{ label, value }], approveLabel, reviseLabel, approving?, approved? }`) after the last message, with `onApprove` and `onRevise`. Approve is the region's ONE primary.
- `labels`: EVERY word, in the app's language. `header` is a slot above the thread; `disabled` makes the composer read-only.
- `assistantAvatar` (initials, a `mark`, or `kind: "logo"` with its `src`), `afterMessages` (a node after the last message: a Divider such as "you approved version 2", an inline Alert for an error) and `composerHint` (a caption under the composer).

Story `Navigation & Data/AI chat`: empty, a conversation with a code block and a tool call, streaming, the preview, approving, disabled, the three slots and an inline error.
