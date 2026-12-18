import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { TablerBell, TablerCalendar, TablerInbox, TablerMenu2, TablerSearch, TablerUser } from '../core/leaf/Icon/tabler.js';
import { noop } from './fixtures.js';

/**
 * WorkspaceShell: application layout frame with TopBar header, Sidebar navigation, primary main region,
 * optional trailing rail slot, and compact navigation drawer.
 */
const meta: Meta = {
  title: 'Shell/WorkspaceShell',
  parameters: { layout: 'fullscreen' },
};
export default meta;

type Story = StoryObj;

const NAV_GROUPS: ReadonlyArray<G.SidebarGroup> = [
  {
    id: 'main',
    label: 'Vận hành',
    items: [
      { id: 'home', label: 'Tổng quan', href: '#home', source: TablerInbox },
      { id: 'calendar', label: 'Lịch hẹn', href: '#calendar', source: TablerCalendar, badge: 4 },
      { id: 'customers', label: 'Khách hàng', href: '#customers', source: TablerUser },
      { id: 'search', label: 'Tra cứu', href: '#search', source: TablerSearch },
    ],
  },
];

export const DefaultWithSidebarAndRail: Story = {
  render: () => (
    <div style={{ minHeight: '34rem' }}>
      <G.WorkspaceShell
        header={
          <G.TopBar
            brand={<G.Text isStrong>NIVO Chi nhánh Quận 1</G.Text>}
            actions={<G.IconButton variant="border" source={TablerBell} label="Thông báo" onPress={noop} />}
          />
        }
        navigation={<G.Sidebar label="Điều hướng chính" groups={NAV_GROUPS} selectedKey="home" />}
        navigationLabel="Điều hướng chính"
        navigationDrawer={{
          title: 'Điều hướng chính',
          openLabel: 'Mở danh mục',
          closeLabel: 'Đóng',
          source: TablerMenu2,
          rowTitle: 'Tổng quan',
          content: <G.Sidebar label="Điều hướng chính" presentation="drawer" groups={NAV_GROUPS} selectedKey="home" />,
        }}
        primaryLabel="Nội dung chính"
        primary={
          <G.Inset>
            <G.Section title="Lịch hẹn hôm nay" description="Theo dõi tiến độ tiếp đón và phân bổ kỹ thuật viên.">
              <G.Text>Có 12 lịch hẹn đã xác nhận trong khung giờ sáng và 8 lịch hẹn buổi chiều.</G.Text>
            </G.Section>
          </G.Inset>
        }
        railLabel="Thông tin nhanh"
        rail={
          <G.Stack gap="row">
            <G.Text role="label.group" tone="muted">Trạng thái ca trực</G.Text>
            <G.Text>5 kỹ thuật viên đang sẵn sàng tiếp nhận khách mới.</G.Text>
          </G.Stack>
        }
      />
    </div>
  ),
};

export const FixedViewport: Story = {
  render: () => (
    <div style={{ height: '30rem', overflow: 'hidden' }}>
      <G.WorkspaceShell
        viewport="fixed"
        header={<G.TopBar brand={<G.Text isStrong>Bàn điều phối</G.Text>} />}
        navigation={<G.Sidebar label="Điều hướng" groups={NAV_GROUPS} selectedKey="home" />}
        navigationLabel="Điều hướng"
        primaryLabel="Khu vực chính"
        primary={
          <G.Inset>
            <G.Section title="Hàng chờ xử lý">
              <G.Text>Khung cố định theo chiều cao cửa sổ, thanh tiêu đề giữ nguyên trên cùng.</G.Text>
            </G.Section>
          </G.Inset>
        }
      />
    </div>
  ),
};
