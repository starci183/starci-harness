import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { Matrix, State, noop } from './fixtures.js';

/**
 * NoteRow: one remembered note row inside an agent's memory list, showing kind/source, sentence, scope, usage and actions.
 * Covers Core & Offset Pop, light & dark via Storybook globals, ready and loading states.
 */
const meta: Meta = { title: 'Agent/NoteRow', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const ACTIVE_NOTE: G.NoteRowData = {
  id: 'note-hours',
  kind: 'Quy tắc',
  source: 'từ phiên thiết lập, 26 Th11',
  text: 'Luôn xác nhận chi nhánh Quận 3 hay Quận 7 trước khi chốt lịch đặt cho khách mới.',
  scope: { label: 'Chỉ áp dụng cho kênh Zalo OA', promote: { label: 'Áp dụng toàn shop', press: noop } },
  usage: { label: 'Đã dùng trong 14 lượt', href: '#runs' },
  edit: { label: 'Sửa ghi nhớ', press: noop },
  menu: { label: 'Thêm thao tác', entries: [{ id: 'archive', label: 'Ngừng áp dụng', tone: 'danger' }] },
};

const UNUSED_NOTE: G.NoteRowData = {
  id: 'note-tone',
  kind: 'Sở thích',
  source: 'chủ shop chỉnh sửa, 02 Th12',
  text: 'Xưng "em" và gọi khách là "anh/chị", tránh dùng câu quá trang trọng.',
  scope: { label: 'Toàn bộ cửa hàng' },
  usage: { label: 'Chưa dùng lần nào' },
  edit: { label: 'Sửa ghi nhớ', press: noop },
};

/** Ready rows (used with promote + unused) and loading skeleton parity row. */
export const States: Story = {
  render: () => (
    <Matrix maxWidth={780}>
      <State label="Used and unused NoteRow items" direction="column">
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          <G.NoteRow note={ACTIVE_NOTE} />
          <G.NoteRow note={UNUSED_NOTE} />
        </ul>
      </State>
      <State label="isLoading: skeleton parity row" direction="column">
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          <G.NoteRow note={ACTIVE_NOTE} isLoading />
        </ul>
      </State>
    </Matrix>
  ),
  play: async ({ canvasElement }) => {
    const rows = canvasElement.querySelectorAll<HTMLElement>('[data-component="NoteRow"]');
    expect(rows.length).toBe(3);
    expect(rows[0]?.getAttribute('data-grammar-row-id')).toBe('note-hours');
  },
};
