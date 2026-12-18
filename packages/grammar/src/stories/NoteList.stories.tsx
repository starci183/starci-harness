import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/NoteList', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const COLUMNS: G.NoteListColumns = {
  note: 'Ghi nhớ',
  scope: 'Phạm vi',
  usage: 'Sử dụng',
};

const NOTES: ReadonlyArray<G.NoteRowData> = [
  {
    id: 'n1',
    kind: 'Quy tắc',
    source: 'Hội thoại thiết lập, 26/11',
    text: 'Luôn xác nhận địa chỉ giao hàng trước khi tạo vận đơn.',
    scope: { label: 'Toàn cửa hàng' },
    usage: { label: 'Trong 14 lượt chạy', href: '#runs' },
    edit: { label: 'Sửa ghi nhớ', press: () => undefined },
  },
  {
    id: 'n2',
    kind: 'Sở thích',
    source: 'Khách hàng Lan Nguyễn',
    text: 'Ưu tiên giao hàng khung giờ 14:00 đến 17:00.',
    scope: { label: 'Khách hàng này', promote: { label: 'Áp dụng toàn bộ', press: () => undefined } },
    usage: { label: 'Chưa sử dụng' },
  },
];

const Scene = () => (
  <G.Stack gap="section">
    <G.NoteList
      label="Những gì trợ lý đang nhớ"
      columns={COLUMNS}
      notes={NOTES}
      empty={<G.EmptyNotice message="Chưa có ghi nhớ nào" />}
    />
    <G.NoteList
      label="Đang tải ghi nhớ"
      columns={COLUMNS}
      notes={NOTES}
      empty={<G.EmptyNotice message="Chưa có ghi nhớ nào" />}
      isLoading
    />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
