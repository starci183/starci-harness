import type { ReactNode } from 'react';
import {
  HeroArrowsRightLeft, HeroBell, HeroCircleStack, HeroEllipsisHorizontal, HeroInbox, HeroMagnifyingGlass, HeroSparkles,
} from '../../../core/leaf/Icon/heroicons.js';
import {
  HeroBrain, HeroChatBubbleLeftRight, HeroClipboardDocumentCheck, HeroCog6Tooth, HeroFunnel, HeroHome, HeroListBullet, HeroPuzzlePiece, HeroRobot, HeroSquares2X2, HeroUserCircle, HeroUsers, HeroViewColumns, HeroWrenchScrewdriver,
} from '../../heroicons.js';
import { BottomNav, Cluster, DropdownMenu, IconButton, IdentityLockup, PressableField, Sidebar, TopBar, WorkspaceShell, type SidebarGroup } from '../../../common/index.js';

import { vendorSource } from './marks.js';

const waiting = { badge: 6, badgeLabel: '6 việc chờ duyệt', badgeTone: 'danger' } as const;
const daily = [
  { id: 'overview', label: 'Tổng quan', source: HeroSquares2X2, href: '/' },
  { id: 'chat', label: 'Trò chuyện', source: HeroChatBubbleLeftRight, href: '/chat' },
  { id: 'assistant', label: 'Trợ lý', source: HeroSparkles, href: '/assistant' },
  { id: 'approvals', label: 'Chờ duyệt', source: HeroClipboardDocumentCheck, href: '/approvals', ...waiting },
  { id: 'tasks', label: 'Việc', source: HeroViewColumns, href: '/tasks' },
  { id: 'inbox', label: 'Hộp thư', source: HeroInbox, href: '/inbox' },
  { id: 'people', label: 'Khách hàng', source: HeroUsers, href: '/people' },
];
const operate: SidebarGroup = {
  id: 'operate',
  label: 'Điều hành',
  items: [
    { id: 'flows', label: 'Luồng việc', source: HeroArrowsRightLeft, href: '/flows' },
    { id: 'agents', label: 'Agent', source: HeroRobot, href: '/agents' },
    { id: 'leads', label: 'Lead', source: HeroFunnel, href: '/leads' },
    { id: 'knowledge', label: 'Kiến thức', source: HeroBrain, href: '/knowledge' },
    { id: 'data', label: 'Dữ liệu', source: HeroCircleStack, href: '/data' },
  ],
};
const manage: SidebarGroup = {
  id: 'manage',
  label: 'Quản trị',
  items: [
    { id: 'setup', label: 'Thiết lập', source: HeroWrenchScrewdriver, href: '/setup' },
    { id: 'team', label: 'Đội ngũ', source: HeroUserCircle, href: '/team' },
    { id: 'connections', label: 'Kết nối', source: HeroPuzzlePiece, href: '/connections' },
    { id: 'settings', label: 'Cài đặt', source: HeroCog6Tooth, href: '/settings' },
  ],
};
const more: SidebarGroup = { id: 'more', items: [{ id: 'help', label: 'Trợ giúp', source: HeroSparkles, href: '/help' }] };
const noop = (): void => undefined;
const bar = daily.filter((item) => ['overview', 'chat', 'approvals', 'inbox'].includes(item.id));

const Workspace = () => (
  <DropdownMenu placement="bottom start" entries={[{ id: 'nha-may', label: 'Nhà Mây' }]} trigger={<IdentityLockup title="Nhà Mây" markTone="solid" markShape="rounded" size="control" />} />
);

const Account = () => (
  <DropdownMenu placement="bottom end" entries={[{ id: 'out', label: 'Đăng xuất' }]} trigger={<IdentityLockup kind="person" title="Nguyễn Minh An" subtitle="Chủ sở hữu" size="control" />} />
);

/** The app round a page: written once in the app's layout, never in a page. */
export const AppFrame = ({ place, children }: { readonly place: string; readonly children: ReactNode }) => (
  <WorkspaceShell
    viewport="fixed"
    align="stretch"
    header={(
      <TopBar
        startInset="sidebar"
        brand={<Workspace />}
        search={{
          wide: <PressableField label="Tìm kiếm" placeholder="Tìm kiếm" source={HeroMagnifyingGlass} shortcut="Ctrl K" onPress={noop} />,
          compact: <IconButton label="Tìm kiếm" source={HeroMagnifyingGlass} onPress={noop} />,
        }}
        actions={<Cluster gap="inline" align="center" wrap={false}><IconButton label="Thông báo" source={HeroBell} badge={5} badgeLabel="5 thông báo mới" onPress={noop} /><Account /></Cluster>}
      />
    )}
    navigation={<Sidebar label="Các trang" groups={[{ id: 'daily', items: daily }, operate, manage]} more={{ label: 'Thêm', source: HeroEllipsisHorizontal, groups: [more] }} selectedKey={place} />}
    navigationLabel="Các trang"
    navigationTrack="intrinsic"
    navigationVisibility="wide"
    compactNavigation={<BottomNav items={bar} selectedKey={place} more={{ label: 'Thêm', source: HeroEllipsisHorizontal, closeLabel: 'Đóng', groups: [{ id: 'daily', items: daily.filter((item) => !bar.includes(item)) }, operate, manage] }} />}
    compactNavigationLabel="Các trang"
    mainLandmark="caller"
    primary={children}
  />
);

const benchPlaces = [
  { id: 'home', label: 'Tổng quan', source: HeroHome, href: '/' },
  { id: 'log', label: 'Nhật ký', source: HeroListBullet, href: '/log' },
  { id: 'connect', label: 'Kết nối AI', source: HeroRobot, href: '/connect' },
];
const bench: ReadonlyArray<SidebarGroup> = [
  { id: 'bench', items: benchPlaces },
  { id: 'talk', label: 'Nhắn tin', items: [{ id: 'parley', label: 'Parley', source: vendorSource('parley'), href: '/parley' }] },
  { id: 'stay', label: 'Khách sạn', items: [{ id: 'stayline', label: 'Stayline', source: vendorSource('stayline'), href: '/stayline' }] },
  { id: 'sell', label: 'Bán hàng', items: [{ id: 'tillbox', label: 'Tillbox', source: vendorSource('tillbox'), href: '/tillbox' }] },
];

/** The frame of a workbench: the vendors stand in the menu by their own logos, and the bar holds no search. */
export const BenchFrame = ({ place, children }: { readonly place: string; readonly children: ReactNode }) => (
  <WorkspaceShell
    viewport="fixed"
    align="stretch"
    header={(
      <TopBar
        startInset="sidebar"
        brand={<IdentityLockup title="Bến Thử" markTone="solid" markShape="rounded" size="control" />}
        actions={<Cluster gap="inline" align="center" wrap={false}><DropdownMenu placement="bottom end" entries={[{ id: 'shop', label: 'Sample Shop' }]} trigger={<IdentityLockup kind="person" title="Sample Shop" size="control" />} /><Account /></Cluster>}
      />
    )}
    navigation={<Sidebar label="Các trang" groups={[...bench]} selectedKey={place} />}
    navigationLabel="Các trang"
    navigationTrack="intrinsic"
    navigationVisibility="wide"
    compactNavigation={<BottomNav items={benchPlaces} selectedKey={place} more={{ label: 'Thêm', source: HeroEllipsisHorizontal, closeLabel: 'Đóng', groups: bench.slice(1) }} />}
    compactNavigationLabel="Các trang"
    mainLandmark="caller"
    primary={children}
  />
);
