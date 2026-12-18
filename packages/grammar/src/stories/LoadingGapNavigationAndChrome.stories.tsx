import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix, State } from './fixtures.js';

/**
 * Loading parity stories for navigation & chrome components from A18-STORY-06:
 * Board, Drawer, PageIntro, PageToolbar, Pagination, TableOfContents, Tabs, IdentityLockup.
 * Renders in Core & Offset Pop, light & dark via Storybook toolbar.
 */
const meta: Meta = { title: 'States/Loading Gaps — Navigation & Chrome', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const boardColumns: readonly G.BoardColumn[] = [
  {
    id: 'new',
    title: 'Mới tiếp nhận',
    count: 2,
    empty: 'Chưa có yêu cầu mới',
    items: [
      { id: 'c1', title: 'Nguyễn Minh Anh — Tư vấn gói Scale', description: 'Yêu cầu báo giá cho 15 nhân sự vận hành' },
      { id: 'c2', title: 'Trần Quốc Bảo — Kết nối Zalo OA', description: 'Cần hỗ trợ xác thực webhook sản phẩm' },
    ],
  },
  {
    id: 'review',
    title: 'Chờ phê duyệt',
    count: 1,
    empty: 'Không có hồ sơ chờ duyệt',
    items: [
      { id: 'c3', title: 'Công ty An Khang — Gia hạn năm', description: 'Đề xuất chiết khấu thanh toán theo quý' },
    ],
  },
];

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

export const BoardAndDrawerLoading: Story = {
  render: () => (
    <Matrix maxWidth={780}>
      <State label="Board — ready vs loading" direction="column">
        <G.Stack gap="section">
          <G.Board label="Quy trình xử lý yêu cầu" columns={boardColumns} />
          <G.Board label="Quy trình xử lý yêu cầu" columns={boardColumns} isLoading />
        </G.Stack>
      </State>
      <State label="Drawer — loading trigger state" direction="column">
        <G.Drawer
          title="Chi tiết hồ sơ khách hàng"
          description="Thông tin đồng bộ từ kênh chăm sóc"
          isLoading
          trigger={<G.Button variant="border">Mở ngăn chi tiết (đang tải)</G.Button>}
        >
          <G.Text>Đang tải lịch sử hội thoại và ghi chú vận hành.</G.Text>
        </G.Drawer>
      </State>
    </Matrix>
  ),
};

export const PageChromeLoading: Story = {
  render: () => (
    <Matrix maxWidth={760}>
      <State label="PageIntro — ready vs loading" direction="column">
        <G.Stack gap="row">
          <G.PageIntro
            title="Trung tâm vận hành Quận 3"
            headingLevel={2}
            lines={[{ id: 'hours', text: 'Giờ hoạt động: 08:00 – 21:00 hằng ngày' }]}
            description="Quản lý lịch hẹn, phân công nhân sự và phê duyệt yêu cầu từ khách hàng."
          />
          <G.PageIntro
            title="Trung tâm vận hành Quận 3"
            headingLevel={2}
            lines={[{ id: 'hours', text: 'Giờ hoạt động: 08:00 – 21:00 hằng ngày' }]}
            description="Quản lý lịch hẹn, phân công nhân sự và phê duyệt yêu cầu từ khách hàng."
            isLoading
          />
        </G.Stack>
      </State>
      <State label="PageToolbar — ready vs loading" direction="column">
        <G.Stack gap="row">
          <G.PageToolbar
            label="Thanh công cụ lọc hồ sơ"
            search={<G.SearchField label="Tìm hồ sơ" placeholder="Tìm theo tên hoặc mã đơn" />}
            tabs={{ label: 'Chế độ xem', items: tabItems, selectedKey: 'all', onSelect: () => undefined }}
          />
          <G.PageToolbar
            label="Thanh công cụ lọc hồ sơ"
            search={<G.SearchField label="Tìm hồ sơ" placeholder="Tìm theo tên hoặc mã đơn" />}
            tabs={{ label: 'Chế độ xem', items: tabItems, selectedKey: 'all', onSelect: () => undefined }}
            isLoading
          />
        </G.Stack>
      </State>
      <State label="IdentityLockup — ready vs region loading" direction="column">
        <G.Stack gap="row">
          <G.IdentityLockup title="NIVO Workspace" subtitle="Quản trị viên vận hành" />
          <G.SurfaceCard isLoading>
            <G.IdentityLockup title="NIVO Workspace" subtitle="Quản trị viên vận hành" />
          </G.SurfaceCard>
        </G.Stack>
      </State>
    </Matrix>
  ),
};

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
