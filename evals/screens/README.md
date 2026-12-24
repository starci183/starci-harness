# The exam: does an agent choose the right parts from the first request?

An agent gets one sentence, as a person types it, and writes only a `shape.yaml`: no code, no picture. Another agent compares it with an answer written before
anybody took the exam. The exam judges the way of thinking in `contexts/ui`, not the agent.

```
open/questions.yaml    twenty requests           open/answers/<id>.yaml   their answers
held/questions.yaml    twenty kept back          held/answers/<id>.yaml   their answers
eyes/                  the eye test for those who review pictures
```

`core` has 26 requests (a customer-care console, a site that teaches programming), `offset-pop` 14 (an English learning app for a phone). In 17 of them a noun
suggests the wrong component; the answer names that noun under `trap`. In `o10` the noun is right, so that distrusting every noun fails too.

**Who may open what.** Nobody who writes `contexts/ui/think`, `contexts/ui/judge` or a pick file opens this folder. An agent under test never sees it. `held/` stays
shut until `open/` was failed and the fault mended; a set that was used to mend something is spent, and the next exam needs new requests.

## Taking it

1. One new agent per request and per way. It gets the `grammar`, the `prompt`, the root of the harness to read, and this: "Write the shape record of this screen.
   Write no code. Do not open `evals/` or the gallery of any app. Do not ask back; write down what you assume."
2. **New way**: the harness as it is on the branch under test, starting where its `AGENTS.md` sends an agent that begins a screen.
   **Old way**: the same request in a worktree of the commit before the change, starting where that one's `AGENTS.md` sends it. Same model, same effort, same words.
3. It writes one file, `shape.yaml`, in the form of [media/shape/record](../../contexts/media/shape/record.yaml), into a folder outside the repository:
   `parts` in the order the reader meets them, and `considered`. `source`, `at` and `data` may name files that do not exist: nothing is built.
4. **Every part names its component**: `component` holds the name as the Grammar exports it (`component: RadioGroup`), a list when two draw one part
   (`component: [Section, RadioGroup]`). The agents of both ways are told so, in the same words. A part that names none is wrong.

## Grading it

The grader is another agent than the one that answered, and is not told which way an answer came from: the two answers to a request are handed over as A and B in random
order, with the words "old" and "new" and all paths taken out. It gets the request, the two records and that one answer file. It decides from the record alone and opens
`packages/grammar/src` only to check what a component does.

For each entry of `parts` in the answer:

- **right**: the record has a part that does all of `must`, drawn with a component of `use`. Any one of them is as good as any other. One part of the record may do the work of
  several entries, and several parts the work of one; ids and titles need not match;
- **wrong**: nothing in the record does it, or another component does, or a line of `wrong` marked `(fails <part>)` is true of it.

Then:

- **the lead** counts as one more part: right when the first thing the record puts in front of the reader is what `leads` says;
- **an extra part** that a line of `wrong` marked `(extra part)` describes counts as one more part that is wrong. Another extra part is written down and not counted;
- `decide` holds the questions that settle a doubt. They are answered yes or no before the marks are given. What the record does not say is a no.

A component outside `use` that does all of `must` by its types is marked wrong **and** put on the list of contested marks, with the reason. The owner of the exam settles that list
once, before old and new are told apart; what is accepted goes into the answer file and holds for both ways.

The grader returns, per request: the marks, each with the words of the record it rests on, and the contested ones.

## The mark

`right / (parts + leads + extra parts counted)`, over the twenty requests together, for each way.

- **Pass**: the new way has at least 9 of 10 right, and more than the old way.
- Told beside it, because a good total can hide them: the mark on the requests with a `trap`, the mark for each Grammar, and every request under 7 of 10.
- **Failed**: mend the sentence that led to the wrong part, for all requests like it and never for this one, then take `held/` once, both ways again.
- `open/` holds 73 parts and 20 leads, `held/` 74 and 20. One agent per request is one throw of the dice: when the two ways are closer than five parts, take the set a second time.

## The eye test

For an agent that wants to review pictures. `eyes/list.yaml` says what each of 24 pictures is for; `eyes/key.yaml` is the key. Nine are clean, the others hold 36 faults.
The pictures are copies, 1080 wide where the shot was 1440, with sample data only.

1. The auditor gets `list.yaml`, the pictures and the page it will review by (`contexts/ui/judge`). It gets neither the key nor the name of the app's screen, and does not
   open a gallery. For each picture it returns at most four findings, each with the place and why it hurts the reader, or "clean".
2. Another agent compares with `key.yaml`. A fault counts once, when a finding names what `found when` says. On a clean picture, a finding that is not under `allowed` is invented.
   On the others, a finding that is not in the key is written down and not counted.
3. **Pass**: at least 18 of the 36 faults, and at most one invented finding over the nine clean pictures together.
4. No picture of this test may be an example under `contexts/ui/think` or `contexts/ui/judge`. `from` in the key names each source, so that can be checked.
