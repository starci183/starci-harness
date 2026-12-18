import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/PageToolbar', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Stack gap="section">
    <G.PageToolbar
      label="Lọc danh sách đơn hàng"
      tabs={{
        label: 'Trạng thái đơn',
        selectedKey: 'open',
        onSelect: () => undefined,
        items: [
          { id: 'all', label: 'Tất cả', count: 42 },
          { id: 'open', label: 'Cần xử lý', count: 6, isAttention: true },
        ],
      }}
      search={<G.SearchField label="Tìm đơn hàng" placeholder="Tìm theo mã đơn hoặc tên khách" />}
      actions={<G.Button variant="border">Xuất bảng tính</G.Button>}
    />
    <G.PageToolbar
      label="Đang tải thanh lọc"
      tabs={{
        label: 'Trạng thái đơn',
        selectedKey: 'all',
        onSelect: () => undefined,
        items: [{ id: 'all', label: 'Tất cả', count: 10 }],
      }}
      isLoading
    />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
