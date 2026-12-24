# Message bubble: MessageBubble

Contract: [MessageBubble](../../grammar/contract.md#messagebubble). How each face, a run, a card and a reaction are drawn: [core](../../grammar/core/look.md#conversation), [offset-pop](../../grammar/offset-pop/look.md#conversation).

## Job
Show one message of a conversation. Every conversation between people is `MessageBubble` messages in a thread the app keeps; no screen draws its own bubble and no app restyles a face (no `className`, no `style`, no class string reaching
`starci-core-message-*`). One reader alone with one assistant is [AI chat](ai-chat.md).

A grammar without `MessageBubble` says in its README what it speaks through instead ([offset-pop](../../grammar/offset-pop/README.md#only-here-and-not-here)).

## Choose

Which component: [pick/talk/message-bubble.thread](../pick/talk/message-bubble.thread.yaml) `message-bubble.choose.thread` (what holds the conversation), `message-bubble.choose.part` (what a piece of it is),
`message-bubble.choose.suggestions` (how the reader answers in one press).

Choice `message-bubble.choose.side`: whose message it is. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| mine | the reader wrote it, or a draft the reader may send | `side="outgoing"`; a draft says so in its `meta` or `status` ("Draft, not sent yet"), no prop marks it | judgement |
| theirs | anyone else wrote it: a person, an agent, the system | `side="incoming"` (the default) | judgement |

Choice `message-bubble.choose.content`: what the bubble body is. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| text | the message is words, or its structured payload is absent or unknown | `content="text"` (the default), `format="markdown"` for a Markdown string | judgement |
| card | a structured message (a new lead, a contact overdue, a booking made, a job cancelled): a title with a chip, a body or facts, then answers | `content="card"` composing `Text`, `Badge`, `StatusDot`, `DescriptionList` in `body`, its answers in `keyboard` and `replyKeyboard`. A card that waits says so in its chip and words, never in an edge | story `Navigation & Data/Chat parts/MessageCards` |

Choice `message-bubble.choose.keyboard`: what a card's bottom area is. The first row that applies wins. A card that is only a question with its answers is a `ChoiceCard` and has no keyboard.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| answered | someone already answered the card | `keyboard={{ kind: "settled", line }}` ("Approved by An · 10:32"); keys that only open a page may stay as `rows` instead | judgement |
| value | the card asks for words, a number or a date | `keyboard={{ kind: "input", field, send }}`, the field with `isLabelHidden` and a placeholder saying what is asked | judgement |
| pick | the card states something and asks the reader to pick one of several options, each with its own fact (a price, the seats left) | `keyboard={{ kind: "list", label, keys }}`, the fact in `meta` | judgement |
| answers | the card offers answers or links | `keyboard={{ kind: "rows", label, rows }}`; a key's `kind` states its weight, `opens` one that leads to a page | judgement |
| quick replies | replies that answer from under the card, as a reply keyboard does | `replyKeyboard={{ kind: "rows", label, rows }}`, which may stand with a `keyboard` | judgement |
| informs | nothing to answer | no `keyboard` | judgement |

An app never draws a keyboard from `Button width="fill"` or a `Grid`, and never places `CardKeyboard` itself.

Choice `message-status.choose.fact`: which authority-owned message fact the footer reports.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| receipt | an actual send, delivery or read acknowledgement is known | `MessageStatus kind="receipt"`, with `readers` only when seen | type: receipt states and reader placement; visible localized label |
| transport | the transport reports its current send outcome | `MessageStatus kind="transport"` | type: transport states; visible localized label |

## What a message holds
- **Its own words** are the body: plain words, a link, a mention (`Text isStrong`), code, a muted line. An attachment, an approval card and a reaction row go in `footer`.
- **Its sender**: `avatar` on every bubble of both sides, `author`, and `isAgent` for an AI agent. `groupPosition` is the app's to compute from the sender and the time gap; the family decides what a run repeats.
- **The message it answers** is `ReplyStrip` as the first line of the body, with `onPress` to scroll to the original and ring it. Draw NO strip when the answer directly follows the message it replies to: the reader sees it right above.
- **A question with answers** is ONE `ChoiceCard` as the body of a card. The question never lists the answers again nor asks for a number; `other` is the last cell, which focuses the composer. The app posts the choice as the reader's own message. A
  destructive answer asks once more. Never a row of Buttons under a text bubble for a question.
- **Suggested replies in a card** that explains something (a stop card) are in its `body`: one `Section kind="list" layout="suggestions" ariaLabel empty={null}`, a row per reply, `{ id, title: text, onPress: send(text) }` and nothing else. Offers above
  the composer are [button](button.md) suggestions.
- **Reactions** are presentation only: `reactions` (`{ emoji, count, mine }`), and `messageActions` for the rail that reacts, replies and opens the app's `menu` (copy, pin, recall on the reader's own). Putting the composer in reply mode, and the full
  picker of `onMore`, are the app's. An engine card (approval, stop) takes no rail: it keeps its own buttons.
- **Waiting**: while a party writes, its bubble holds `TypingDots` as its body and the answer replaces it in place.
- `isHighlight` rings the one message a link jumped to (lint `one-highlight-per-render`, R359).

## The chat frame

`ChatFrame` is the ONE chat on any host.

- **Header**: a `PaneHeader` (`mark` an Avatar, `title` the name, `status`, `description` the context line); for a customer chat the owner row stands beneath it in the same zone.
- **Thread**: `MessageBubble`s and day `Divider`s, oldest first; the order, the grouping and the day dividers are the app's. It opens at the newest message and follows new ones; `scrollRef` is the element that scrolls, for jump-to-message; `label` names it.
- **Footer**: the composer, or the decision actions of a draft (approve and send, edit, ask the agent to edit, do not send).
- **Empty**: `empty` (an `EmptyNotice`) is what a thread with no message shows. A first read is `isLoading`, never `empty`.

| Host | Write |
| --- | --- |
| a grid | `Pane content="chat"` holding the one `ChatFrame`; the pane takes no `footer`, `head`, `surface` or `inset` |
| a drawer | `Drawer bodyInset="none"` holding the `ChatFrame`, no drawer `footer` |
| a page section | the `ChatFrame` in a box whose height the page gives it |

Stories `Navigation & Data/Chat frame`, `Chat parts`, `Chat surfaces`, `Card keyboard`, `Avatar initials and message actions`.

## Rules
STATE-8, BOUNDARY-7.
