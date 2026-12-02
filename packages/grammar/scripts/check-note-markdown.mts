import { existsSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

/**
 * Logic check of the editor ext's markdown (RichNoteEditor, 0.64.50): storage stays markdown, so reading a note into the editor's
 * document and writing it back must give the note back. Run after `npm run build` (it reads the published module,
 * `dist/core/ext/editor/noteMarkdown.js`, in Node: the round trip needs no DOM).
 *
 *   1. Every note below writes back BYTE FOR BYTE: every link form of a vault note (`[[doc:<id>|label]]`, `[[Title]]`, `[[Title|alias]]`,
 *      `@[record:<type>/<id>|label]`, `@[record:<type>/key=<value>|label]`, `#tag`, `#nested/tag`), the front matter, headings with and
 *      without a blank line after them, a line break inside a paragraph, marks, links, nested, numbered and task lists, quotes and
 *      callouts, code, a divider and a table, and the text that must stay as typed (`[PLACEHOLDER]`, `a_b`, `2 * 3`, "&", "#1").
 *   2. Text typed into the editor that LOOKS like markdown ("# not a heading", "[[not a link]]", "*not italic*") writes escaped and reads
 *      back as the same text.
 *   3. `noteLineTarget` finds the block (and the list item) of a markdown line.
 *
 * An app proves the same round trip over its own notes in its own repository (its `ext/` checks). The comparison is exact here; the
 * normal form an app may compare in is `normaliseNoteMarkdown` (LF line ends, no trailing whitespace, single blank lines).
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const built = resolve(root, "dist/core/ext/editor/noteMarkdown.js")
if (!existsSync(built)) {
    console.error(`check:note-markdown: ${built} is missing; run npm run build first.`)
    process.exit(1)
}
type Json = { type?: string; attrs?: Record<string, unknown>; content?: Json[]; text?: string; marks?: unknown[] }
const markdown = (await import(pathToFileURL(built).href)) as {
    roundTripNoteMarkdown: (text: string) => string
    parseNoteMarkdown: (text: string) => { doc: Json; trailingNewline: boolean }
    serializeNoteMarkdown: (doc: Json, trailingNewline?: boolean) => string
    noteLineTarget: (doc: Json, line: number) => { block: number; item: number | null }
}

const NOTES: Readonly<Record<string, string>> = {
    "every form": `---
title: Quy trình mẫu
tags: [mau, quy-trinh]
---
# Một ghi chú đủ loại

Đoạn có **đậm**, *nghiêng*, ~~gạch~~, \`mã\`, [một liên kết](https://example.com) và A & B.
Dòng thứ hai của cùng đoạn, giữ [PLACEHOLDER] như gõ, a_b_c, 2 * 3, số #1.

## Liên kết
- Ghi chú theo id: [[doc:7f3c2a10-1b2c-4d5e-8f90-123456789abc|Chính sách]]
- Ghi chú theo tên: [[Bắt đầu từ đây]] và tên khác [[Bắt đầu từ đây|trang đầu]]
- Bản ghi: @[record:item/4b1e9c2d-0000-4000-8000-000000000001|Mục một] và theo khoá @[record:item/key=muc-hai|Mục hai]
- Thẻ #gia-ca và #nhom/con (#trong-ngoac)
  - mục con một
  - mục con hai

1. Bước một
2. Bước hai

- [ ] Việc chưa làm
- [x] Việc đã làm

> Một câu trích dẫn.

> [!tip] Mẹo
> Làm trước hai ngày.

\`\`\`ts
const a = "[[không phải link]]"
\`\`\`

---

| Tên | Số |
| --- | ---: |
| Một | 1 |
| Hai | 2 |

Đoạn cuối.
`,
    "questions with a line break": `# Câu hỏi hay gặp

**Có cần đặt trước không?**
Nên đặt trước: xem [[Giờ mở cửa và đặt lịch]]. Không hẹn vẫn được nếu còn chỗ (@[record:item/key=muc-mot|Mục một]).

**Trả bằng cách nào?**
Tiền mặt hoặc chuyển khoản.
`,
    "no final line break": "# Tiêu đề\n\nMột đoạn.",
    "a heading right above its list": "## Giờ mở cửa\n- Mở mọi ngày.\n- Đóng lúc 21:00.\n\n## Đặt lịch\n- Qua tin nhắn [PLACEHOLDER].\n",
    empty: "",
}

const problems: string[] = []
for (const [name, text] of Object.entries(NOTES)) {
    const back = markdown.roundTripNoteMarkdown(text)
    if (back === text) continue
    const before = text.split("\n")
    const after = back.split("\n")
    const line = before.findIndex((each, index) => each !== after[index])
    problems.push(`round trip "${name}": line ${String(line + 1)} ${JSON.stringify(before[line])} came back as ${JSON.stringify(after[line])}`)
}

const TYPED = ["2 * 3 và *không nghiêng*", "[[không phải link]] và @[record:a/b|c] gõ tay", "# không phải tiêu đề", "1. không phải danh sách", "- không phải gạch", "> không phải trích", "a_b và _x_ và `c`", "<div> và a < b", "~~x~~", "dòng một\n# dòng hai", "[PLACEHOLDER] (xem [đây](x)", "\\ và \\*", "* sao", "A & B"]
for (const text of TYPED) {
    const doc: Json = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }
    const written = markdown.serializeNoteMarkdown(doc, false)
    const read = markdown.parseNoteMarkdown(written).doc
    if (JSON.stringify(read) !== JSON.stringify(doc)) problems.push(`typed text ${JSON.stringify(text)} wrote ${JSON.stringify(written)} and read back ${JSON.stringify(read.content)}`)
}

const lines = markdown.parseNoteMarkdown(NOTES["every form"] ?? "").doc
const expect = (line: number, block: number, item: number | null): void => {
    const found = markdown.noteLineTarget(lines, line)
    if (found.block !== block || found.item !== item) problems.push(`line ${String(line)} is block ${String(found.block)} item ${String(found.item)}, expected block ${String(block)} item ${String(item)}`)
}
expect(1, 0, null) // the front matter
expect(5, 1, null) // "# Một ghi chú đủ loại"
expect(10, 3, null) // "## Liên kết"
expect(13, 4, 2) // the third item of the link list
expect(9999, (lines.content?.length ?? 1) - 1, null) // past the end: the last block

if (problems.length > 0) {
    for (const problem of problems) console.error(problem)
    console.error(`check:note-markdown: ${String(problems.length)} problem(s).`)
    process.exit(1)
}
console.log(`check:note-markdown: ${String(Object.keys(NOTES).length)} notes round-trip exactly, ${String(TYPED.length)} typed texts read back, line targets hold.`)
