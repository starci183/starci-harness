import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { NoteEditor, type NoteLinkTarget } from '../core/ext/editor/index.js';
import '../core/ext/editor/styles.css';
import { NOTE_TEXT, TITLES } from './vaultFixtures.js';

/**
 * NOTE EDITOR (0.64.43), the core's editor ext (CodeMirror 6). Live preview: the markdown drawn in place, its raw syntax only on the
 * cursor's line. `[[doc:…|…]]` and `[[Title]]` are note chips (a missing title dashed), `@[record:…|…]` a record chip, `#tag` a tag chip, a
 * `> [!tip]` callout a tinted box, the front matter a properties table. Type `[[`, `@` or `#` for the pickers; Ctrl S saves.
 */
const meta: Meta = { title: 'Vault/Note editor (0.64.43)', parameters: { layout: 'padded' } };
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
const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase();
const SOURCES = {
  notes: async (query: string) => NOTES.filter((note) => fold(note.label).includes(fold(query))),
  records: async (query: string) => RECORDS.filter((record) => fold(record.label).includes(fold(query))),
  tags: async (query: string) => TAGS.filter((tag) => tag.includes(fold(query))),
};
const LABELS = { editor: 'Nội dung ghi chú', notesEmpty: 'Không có ghi chú nào khớp', recordsEmpty: 'Không có bản ghi nào khớp', tagsEmpty: 'Chưa có thẻ này' };

export const LivePreview: Story = {
  render: () => {
    const [text, setText] = useState(NOTE_TEXT);
    const [opened, setOpened] = useState<NoteLinkTarget | null>(null);
    const [saved, setSaved] = useState(0);
    return (
      <>
        <div style={{ height: '34rem', border: '1px solid var(--separator)', overflow: 'auto' }}>
          <NoteEditor value={text} onChange={setText} onSave={() => setSaved((n) => n + 1)} onOpenLink={setOpened} resolveTitle={(title) => TITLES.has(title)} sources={SOURCES} labels={LABELS} placeholder="Bắt đầu viết..." />
        </div>
        <p role="status">Mở: {opened === null ? 'chưa' : JSON.stringify(opened)} · đã lưu {saved} lần</p>
      </>
    );
  },
};

export const ReadOnly: Story = {
  render: () => (
    <div style={{ height: '24rem', border: '1px solid var(--separator)', overflow: 'auto' }}>
      <NoteEditor value={NOTE_TEXT} readOnly resolveTitle={(title) => TITLES.has(title)} labels={LABELS} />
    </div>
  ),
};

export const Empty: Story = {
  render: () => {
    const [text, setText] = useState('');
    return (
      <div style={{ height: '12rem', border: '1px solid var(--separator)' }}>
        <NoteEditor value={text} onChange={setText} sources={SOURCES} labels={LABELS} placeholder="Bắt đầu viết, gõ [[ để liên kết một ghi chú, @ để nhắc một bản ghi..." />
      </div>
    );
  },
};
