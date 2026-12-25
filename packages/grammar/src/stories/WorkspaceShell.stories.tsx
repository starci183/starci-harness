import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { HeroBars3, HeroBell, HeroInbox, HeroMagnifyingGlass } from '../core/leaf/Icon/heroicons.js';
import { HeroCalendar, HeroUser } from './heroicons.js';
import { noop } from './fixtures.js';
import { SearchGlyph } from './fixtures.js';
import { BellGlyph } from './fixtures.js';
import { HomeGlyph } from './fixtures.js';
import { ChartGlyph } from './fixtures.js';
import { GroupGlyph } from './fixtures.js';
import { SettingsGlyph } from './fixtures.js';
import { MenuGlyph } from './fixtures.js';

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
      { id: 'home', label: 'Tổng quan', href: '#home', source: HeroInbox },
      { id: 'calendar', label: 'Lịch hẹn', href: '#calendar', source: HeroCalendar, badge: 4 },
      { id: 'customers', label: 'Khách hàng', href: '#customers', source: HeroUser },
      { id: 'search', label: 'Tra cứu', href: '#search', source: HeroMagnifyingGlass },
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
            actions={<G.IconButton variant="border" source={HeroBell} label="Thông báo" onPress={noop} />}
          />
        }
        navigation={<G.Sidebar label="Điều hướng chính" groups={NAV_GROUPS} selectedKey="home" />}
        navigationLabel="Điều hướng chính"
        navigationDrawer={{
          title: 'Điều hướng chính',
          openLabel: 'Mở danh mục',
          closeLabel: 'Đóng',
          source: HeroBars3,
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

const GROUPS: ReadonlyArray<G.SidebarGroup> = [
  { id: 'work', items: [{ id: 'overview', label: 'Overview', source: HomeGlyph }, { id: 'office', label: 'Office', source: BellGlyph, badge: 4, badgeTone: 'danger', badgeLabel: '4 waiting' }, { id: 'reports', label: 'Reports', source: ChartGlyph }] },
  { id: 'setup', placement: 'end', items: [{ id: 'team', label: 'Team', source: GroupGlyph }, { id: 'settings', label: 'Settings', source: SettingsGlyph }] },
];

const Bar = () => (
  <G.TopBar
    density="adaptive"
    brand={<G.IdentityLockup title="Hoa Moc Spa" markTone="solid" size="control" />}
    actions={<G.Cluster gap="inline"><G.IconButton label="Search" source={SearchGlyph} /><G.IconButton label="Notifications" source={BellGlyph} badge={7} badgeLabel="7 unread" /><G.Avatar name="Le Nguyen" tone="strong" size="md" onPress={() => undefined} /></G.Cluster>}
  />
);

/** An adaptive bar is 64 from 48rem and 52 below it; both hold the one control size. */
export const AdaptiveBar: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <Bar />,
};

/** The same bar as the shell's header: below 48rem the opener band under it keeps its height (52). */
export const AdaptiveBarInTheShell: Story = {
  parameters: { layout: 'fullscreen', grammar: { bleed: true } },
  render: () => (
    <G.WorkspaceShell
      viewport="fixed"
      header={<Bar />}
      navigation={<G.Sidebar label="Workspace" groups={GROUPS} selectedKey="overview" />}
      navigationLabel="Workspace navigation"
      navigationVisibility="wide"
      navigationDrawer={{ title: 'Navigation', openLabel: 'Open navigation', closeLabel: 'Close navigation', source: MenuGlyph, content: <G.Sidebar presentation="drawer" label="Workspace" groups={GROUPS} selectedKey="overview" /> }}
      primaryLabel="Content"
      primary={<G.Page header={{ title: 'Overview' }}><G.Text>Content</G.Text></G.Page>}
    />
  ),
};

AdaptiveBar.parameters = { ...{ layout: 'padded' }, ...AdaptiveBar.parameters };

AdaptiveBarInTheShell.parameters = { ...{ layout: 'padded' }, ...AdaptiveBarInTheShell.parameters };
