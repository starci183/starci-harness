import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix } from './fixtures.js';
import { State } from './fixtures.js';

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

const tocItems = [
  { id: 'overview', label: 'Tổng quan kiến trúc' },
  { id: 'security', label: 'Xác thực và phân quyền' },
  { id: 'audit', label: 'Nhật ký kiểm toán' },
] as const;

const tabItems = [
  { id: 'all', label: 'Tất cả', count: 24 },
  { id: 'pending', label: 'Chờ duyệt', count: 6 },
  { id: 'done', label: 'Hoàn tất', count: 18 },
] as const;

export const NavigationRegionLoading: Story = {
  render: () => (
    <Matrix maxWidth={760}>
      <State label="Tabs, Pagination & TableOfContents — ready" direction="column">
        <G.Stack gap="row">
          <G.Tabs kind="filter" label="Bộ lọc trạng thái" items={tabItems} selectedKey="all" onSelect={() => undefined} />
          <G.Pagination page={2} pageCount={8} onPageChange={() => undefined} label="Phân trang danh sách" previousLabel="Trang trước" nextLabel="Trang sau" pageLabel={(p) => `Trang ${String(p)}`} />
          <G.TableOfContents title="Trong tài liệu này" items={tocItems} activeId="overview" />
        </G.Stack>
      </State>
      <State label="Tabs, Pagination & TableOfContents — region loading" direction="column">
        <G.SurfaceCard isLoading>
          <G.Stack gap="row">
            <G.Tabs kind="filter" label="Bộ lọc trạng thái" items={tabItems} selectedKey="all" onSelect={() => undefined} />
            <G.Pagination page={2} pageCount={8} onPageChange={() => undefined} label="Phân trang danh sách" previousLabel="Trang trước" nextLabel="Trang sau" pageLabel={(p) => `Trang ${String(p)}`} />
            <G.TableOfContents title="Trong tài liệu này" items={tocItems} activeId="overview" />
          </G.Stack>
        </G.SurfaceCard>
      </State>
    </Matrix>
  ),
};

NavigationRegionLoading.parameters = { ...{ layout: 'padded' }, ...NavigationRegionLoading.parameters };
