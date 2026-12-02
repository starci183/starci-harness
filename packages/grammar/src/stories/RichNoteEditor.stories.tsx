import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { RichNoteEditor, type NoteLinkTarget, type RichNoteEditorLabels, type RichNoteEditorReveal } from '../core/ext/editor/index.js';
import '../core/ext/editor/styles.css';
import { NOTE_TEXT, TITLES } from './vaultFixtures.js';

/**
 * RICH NOTE EDITOR (0.64.50), the core's editor ext on Tiptap (MIT packages only). The note is stored as MARKDOWN and shown like a word
 * processor: no syntax on screen. Select words for the format menu (bold, italic, heading, list, link); type "/" for the block menu
 * (headings, lists, checklist, table, quote, divider, note link, record mention); `[[` for notes, `@` for records, `#` (then a letter) for
 * tags. A note is an accent chip (a title no note has: dashed), a record a green chip. Ctrl S saves; the markdown under each story is what
 * `onChange` hands back. `LongNote` proves the scroll: the editor fills a fixed-height flex pane and scrolls inside it, the page never.
 */
const meta: Meta = { title: 'Vault/Rich note editor (0.64.50)', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const NOTES = [
  { id: '7f3c2a10-1b2c-4d5e-8f90-123456789abc', label: 'Chính sách khách hàng thân thiết', hint: 'Khách hàng' },
  { id: '9a8b7c6d-1111-4222-8333-444455556666', label: 'Bắt đầu từ đây' },
  { id: '0c0c0c0c-2222-4333-8444-555566667777', label: 'Quy trình chăm sóc da mặt', hint: 'Dịch vụ' },
];
const RECORDS = [
  { typeKey: 'service', id: '4b1e9c2d-0000-4000-8000-000000000001', label: 'Facial cơ bản', hint: 'Dịch vụ · 450.000đ' },
  { typeKey: 'service', id: '4b1e9c2d-0000-4000-8000-000000000002', label: 'Massage đá nóng 90 phút', hint: 'Dịch vụ · 690.000đ' },
  { typeKey: 'customer', id: '4b1e9c2d-0000-4000-8000-000000000003', label: 'Nguyễn Thu Trang', hint: 'Khách hàng' },
];
const TAGS = ['gia', 'dich-vu', 'dich-vu/combo', 'khach-hang'];
const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();
const SOURCES = {
  notes: async (query: string) => NOTES.filter((note) => fold(note.label).includes(fold(query))),
  records: async (query: string) => RECORDS.filter((record) => fold(record.label).includes(fold(query))),
  tags: async (query: string) => TAGS.filter((tag) => tag.includes(fold(query))),
};
const LABELS: RichNoteEditorLabels = {
  editor: 'Nội dung ghi chú',
  notesEmpty: 'Không có ghi chú nào khớp',
  recordsEmpty: 'Không có bản ghi nào khớp',
  tagsEmpty: 'Chưa có thẻ này',
  blocksEmpty: 'Không có khối nào khớp',
  formatMenu: 'Định dạng',
  bold: 'In đậm',
  italic: 'In nghiêng',
  heading: 'Tiêu đề',
  bulletList: 'Danh sách',
  link: 'Liên kết',
  linkUrl: 'Địa chỉ liên kết',
  linkApply: 'Gắn liên kết',
  linkRemove: 'Bỏ liên kết',
  notesPicker: 'Ghi chú',
  recordsPicker: 'Bản ghi',
  tagsPicker: 'Thẻ',
  blocksPicker: 'Chèn khối',
  blocks: {
    h1: 'Tiêu đề 1',
    h2: 'Tiêu đề 2',
    h3: 'Tiêu đề 3',
    bullet: 'Danh sách chấm',
    numbered: 'Danh sách số',
    check: 'Danh sách việc',
    table: 'Bảng',
    quote: 'Trích dẫn',
    divider: 'Đường kẻ',
    note: 'Liên kết ghi chú',
    record: 'Nhắc bản ghi',
  },
};

/** A fixed-height pane, laid out the way an app's pane is: a column flex box the editor fills. */
const Pane = ({ height, children }: { readonly height: string; readonly children: React.ReactNode }) => (
  <div data-story-pane="true" style={{ display: 'flex', flexDirection: 'column', height, border: '1px solid var(--separator)', borderRadius: '0.75rem', overflow: 'hidden' }}>
    {children}
  </div>
);

/** The markdown the editor hands back, under the pane. */
const Markdown = ({ text }: { readonly text: string }) => (
  <pre data-story-markdown="true" style={{ maxHeight: '12rem', overflow: 'auto', margin: '1rem 0 0', fontSize: '0.75rem', whiteSpace: 'pre-wrap' }}>
    {text}
  </pre>
);

export const Empty: Story = {
  render: () => {
    const [text, setText] = useState('');
    return (
      <>
        <Pane height="14rem">
          <RichNoteEditor value={text} onChange={setText} sources={SOURCES} labels={LABELS} placeholder="Bắt đầu viết, gõ / để chèn khối, [[ để liên kết ghi chú, @ để nhắc bản ghi..." />
        </Pane>
        <Markdown text={text} />
      </>
    );
  },
};

/** Every node the editor holds: front matter, headings, marks, the three chips, tag, lists, checklist, quote, callouts, code, divider, table. */
const EVERY_NODE = `${NOTE_TEXT}
## Bảng và mã

| Dịch vụ | Thời lượng | Giá |
| --- | :---: | ---: |
| Facial cơ bản | 60 phút | 450.000đ |
| Massage đá nóng | 90 phút | 690.000đ |

\`\`\`
Mẫu tin nhắn: Chào chị, bên em xác nhận lịch hẹn lúc 9:00.
\`\`\`

1. Hỏi tên và số điện thoại
2. Hỏi dịch vụ muốn làm

**Khách hỏi giá có gồm sản phẩm không?**
Có. Giá đã gồm sản phẩm dùng trong buổi làm, xem [một trang ngoài](https://example.com).
`;

export const EveryNode: Story = {
  render: () => {
    const [text, setText] = useState(EVERY_NODE);
    const [opened, setOpened] = useState<NoteLinkTarget | null>(null);
    const [saved, setSaved] = useState(0);
    const [words, setWords] = useState(0);
    return (
      <>
        <Pane height="34rem">
          <RichNoteEditor value={text} onChange={setText} onSave={() => setSaved((n) => n + 1)} onOpenLink={setOpened} onWordCount={setWords} resolveTitle={(title) => TITLES.has(title)} sources={SOURCES} labels={LABELS} />
        </Pane>
        <p role="status">
          Mở: {opened === null ? 'chưa' : JSON.stringify(opened)} · đã lưu {saved} lần · {words} từ · {text === EVERY_NODE ? 'markdown như lúc mở' : 'đã sửa'}
        </p>
        <Markdown text={text} />
      </>
    );
  },
};

export const ReadOnly: Story = {
  render: () => (
    <Pane height="24rem">
      <RichNoteEditor value={NOTE_TEXT} readOnly resolveTitle={(title) => TITLES.has(title)} labels={LABELS} />
    </Pane>
  ),
};

/** A long note: the headings an outline jumps to, and enough text that only the editor's own scroller can show it. */
const LONG_TEXT = `${NOTE_TEXT}
## Chăm sóc cơ thể

${Array.from({ length: 24 }, (_, index) => `- Liệu trình ${String(index + 1)}: tẩy da chết, ủ ấm, massage thư giãn.`).join('\n')}

## Combo và ưu đãi

${Array.from({ length: 24 }, (_, index) => `Ưu đãi ${String(index + 1)} áp dụng cho khách đặt trước hai ngày, không cộng với các ưu đãi khác.`).join('\n\n')}

## Ghi chú cho lễ tân

Luôn hỏi khách về dị ứng trước khi chọn liệu trình.
`;

/** The headings of a note with their 1-based lines, outside the front matter (what an app's outline computes from the markdown). */
const headingsOf = (text: string): readonly { readonly id: string; readonly label: string; readonly line: number }[] => {
  const lines = text.split('\n');
  const bodyStart = lines[0] === '---' ? lines.indexOf('---', 1) + 1 : 0;
  return lines.flatMap((line, index) => {
    const match = index >= bodyStart ? /^(#{1,6})\s+(.+)$/.exec(line) : null;
    return match === null ? [] : [{ id: `h-${String(index + 1)}`, label: match[2] ?? '', line: index + 1 }];
  });
};

/**
 * A long note in a 30rem pane beside its outline: the pane does not grow, the editor scrolls inside it and the page never scrolls. An
 * outline entry reveals its heading near the top; "Liệu trình 18" reveals a list item; the last entry asks for a line past the end.
 */
export const LongNote: Story = {
  render: () => {
    const [text, setText] = useState(LONG_TEXT);
    const [reveal, setReveal] = useState<RichNoteEditorReveal | undefined>(undefined);
    const headings = headingsOf(text);
    const itemLine = text.split('\n').findIndex((line) => line.startsWith('- Liệu trình 18:')) + 1;
    const jump = (line: number) => setReveal((now) => ({ line, key: (now?.key ?? 0) + 1 }));
    return (
      <div style={{ display: 'grid', gridTemplateColumns: '16rem minmax(0, 1fr)', gap: '1rem', height: '30rem' }}>
        <div style={{ overflow: 'auto' }}>
          <G.ListBox
            label="Mục lục"
            size="sm"
            selectionMode="none"
            items={[
              ...headings.map((heading) => ({ id: heading.id, label: heading.label })),
              { id: 'item', label: 'Liệu trình 18 (một mục của danh sách)' },
              { id: 'past-end', label: 'Dòng 9999 (quá cuối: về khối cuối)' },
            ]}
            onAction={(id) => jump(id === 'past-end' ? 9999 : id === 'item' ? itemLine : (headings.find((heading) => heading.id === id)?.line ?? 1))}
          />
        </div>
        <Pane height="30rem">
          <RichNoteEditor value={text} onChange={setText} {...(reveal === undefined ? {} : { reveal })} resolveTitle={(title) => TITLES.has(title)} sources={SOURCES} labels={LABELS} />
        </Pane>
      </div>
    );
  },
};
