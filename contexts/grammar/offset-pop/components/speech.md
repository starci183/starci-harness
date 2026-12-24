# Speech: SpeechBubble, SpeakerTag, Narration, ReplyTray (Offset Pop)

Contract: [speech](../../contract.yaml) `roles[].speech`. Offset Pop only, from `@starci/grammar/offset-pop`; it has no
`MessageBubble`. Core draws a conversation with [MessageBubble](../../../ui/components/message-bubble.md).

## Job
Show who speaks and how in a chat on a phone, and let the reader answer with the thumb. The frame is `ChatFrame`; the reader's ready
answers stand in its footer. An assistant's steps are drawn by `Journey`, never as bubbles or narration.

## Choose

Choice `speech.choose.form`: where a message's content goes. The first row that applies wins; `splitSpeech(markdown)` applies the table.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| structured | a code block, a list, a table, a heading, two paragraphs or more, or over 160 characters | the first sentence in a `SpeechBubble`, the rest as `Narration` under its `SpeakerTag`; content that opens with a block, or whose first sentence is itself over 160, has no bubble | judgement |
| short | anything else | one `SpeechBubble`; inline code, a strong word or a link go in `body` | judgement |

Choice `speech.choose.voice`: the shape of a bubble. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| think | a person or an assistant is writing right now | `voice="think"` with `typingLabel`; it holds no words | type |
| shout | good news of at most 40 characters on one line, at most one new in a turn | `voice="shout"`; a longer `text` is drawn as said | judgement |
| whisper | an aside: a hint, a note for this reader | `voice="whisper"`; a look only, nothing is sent or notified differently | judgement |
| say | anything else | no `voice` | judgement |

Choice `speech.choose.tray`: how the reader answers. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| stop | work is running that the reader may stop | `ReplyTray mode="stop"`; the steps are a `Journey` in the thread | judgement |
| choices | a question with a closed set of answers | `mode="choices"`; a tried wrong one keeps its place with `isWrong` | type |
| replies | a few likely lines | `mode="replies"` with `onCompose` when the reader may write | judgement |
| compose | free talk | `mode="compose"` | judgement |

## API

- `SpeechBubble`: `voice` (`say` default, `think`, `shout`, `whisper`), `side` (`start` default, `end`), `hasTail` (default true: only the
  last bubble of a run keeps it), `text` or `body` (`typingLabel` for `think`), `reactions`, `onReact`, `status` (`MessageStatus` props),
  `labels` (`shout`, `whisper`), `isNew`, `isLoading`.
- `SpeakerTag`: `name`, `src`, `time`, `isAgent`, `agentLabel`, `isLoading`. Under the tail of the run's last bubble; none for the reader.
- `Narration`: `children` (`Markdown`, `CodeBlock`, a list), `isLoading`.
- `ReplyTray`: `mode` with its fields, `labels`, `isLoading`.

## States
`isLoading` keeps the shape with a dashed outline. A failed send is `status={{ kind: "transport", state: "failed" }}`, in words. A wrong
choice is yellow, dashed, struck through, crossed, disabled, and read as "not right".

## Keyboard
The bubble, tag and narration are not focusable; a reaction sticker with `onReact` and a `ReplyStrip` with `onPress` are buttons. Choices
are one radio group: Tab enters, the arrows move and select, Enter or Space answers, a press answers. When the tray's content changes while
focus is in it, focus goes to its first control. The compose field sends with Enter.

## Look
The voice is the shape: round with a curved tail, a cloud with two small bubbles, a spiky burst, a dashed edge without shadow. The outline
and the tail are one SVG path, measured by one `ResizeObserver` for the whole page; on the server the bubble is an outlined box of the same
size. Words never rotate or stretch; with `isNew` the outline lands once (`squash`, `hop`, `stamp`). Narration stands on the ground.

## Owner split
- **Grammar owns:** the shapes, the tail, the sticker of reactions, the tray keys, the skeletons.
- **Knowledge decides:** bubble or narration, the voice, the tray mode.
- **App author decides:** every word, the face, the runs (which bubble has the tail) and what a press does.

## Rules
A11Y-1, A11Y-2, FOCUS-1, STATE-8.
