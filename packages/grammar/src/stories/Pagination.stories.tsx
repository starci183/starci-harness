import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/Pagination', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Stack gap="section">
    <G.Pagination
      label="Danh sách trang kết quả"
      page={3}
      pageCount={12}
      onPageChange={() => undefined}
      previousLabel="Trang trước"
      nextLabel="Trang sau"
      pageLabel={(page) => `Trang ${page}`}
      summary="21-30 trong 118 đơn hàng"
    />
    <G.Pagination
      label="Phân trang ngắn"
      page={1}
      pageCount={3}
      onPageChange={() => undefined}
      previousLabel="Previous"
      nextLabel="Next"
      pageLabel={(page) => `Page ${page}`}
    />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
