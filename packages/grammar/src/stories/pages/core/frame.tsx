import type { ReactNode } from 'react';
import { TablerCalendar as IconCalendar } from '../../../core/leaf/Icon/tabler.js';
import { TablerAdjustmentsHorizontal as IconAdjustmentsHorizontal } from '../../../core/leaf/Icon/tabler.js';
import { TablerListCheck as IconListCheck } from '../../../core/leaf/Icon/tabler.js';
import { TablerMessages as IconMessages } from '../../../core/leaf/Icon/tabler.js';
import { TablerUser as IconUser } from '../../../core/leaf/Icon/tabler.js';
import { Avatar, BottomNav, IdentityLockup, Sidebar, TopBar, WorkspaceShell } from '../../../common/index.js';

const places = [
  { id: 'today', label: 'Hôm nay', source: IconListCheck, href: '/today' },
  { id: 'calendar', label: 'Lịch hẹn', source: IconCalendar, href: '/calendar' },
  { id: 'inbox', label: 'Tin nhắn', source: IconMessages, href: '/inbox', badge: 3, badgeLabel: '3 cuộc chưa trả lời' },
  { id: 'customers', label: 'Khách hàng', source: IconUser, href: '/customers' },
];
const settings = { id: 'settings', label: 'Cài đặt', source: IconAdjustmentsHorizontal, href: '/settings' };

/** The app round a page: written once in the app's layout, never in a page. `mainLandmark="caller"`: the page brings its own main region. */
export const AppFrame = ({ place, children }: { readonly place: string; readonly children: ReactNode }) => (
  <WorkspaceShell
    viewport="fixed"
    header={<TopBar startInset="sidebar" brand={<IdentityLockup title="Mộc An" subtitle="Phòng khám da liễu" markShape="rounded" markTone="accent" />} actions={<Avatar name="Khánh Linh" onPress={() => undefined} />} />}
    navigation={<Sidebar label="Các trang" groups={[{ id: 'work', items: places }, { id: 'setup', placement: 'end', items: [settings] }]} selectedKey={place} />}
    navigationLabel="Các trang"
    navigationVisibility="wide"
    compactNavigation={<BottomNav items={[...places, settings]} selectedKey={place} />}
    compactNavigationLabel="Các trang"
    mainLandmark="caller"
    primary={children}
  />
);
