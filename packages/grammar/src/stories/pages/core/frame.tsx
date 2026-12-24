import type { ReactNode } from 'react';
import { HeroAdjustmentsHorizontal as AdjustmentsHorizontalIcon } from '../../../core/leaf/Icon/heroicons.js';
import { HeroCalendar as CalendarIcon, HeroChatBubbleLeftRight as ChatBubbleLeftRightIcon, HeroClipboardDocumentCheck as ClipboardDocumentCheckIcon, HeroUser as UserIcon } from '../../heroicons.js';
import { Avatar, BottomNav, IdentityLockup, Sidebar, TopBar, WorkspaceShell } from '../../../common/index.js';

const places = [
  { id: 'today', label: 'Hôm nay', source: ClipboardDocumentCheckIcon, href: '/today' },
  { id: 'calendar', label: 'Lịch hẹn', source: CalendarIcon, href: '/calendar' },
  { id: 'inbox', label: 'Tin nhắn', source: ChatBubbleLeftRightIcon, href: '/inbox', badge: 3, badgeLabel: '3 cuộc chưa trả lời' },
  { id: 'customers', label: 'Khách hàng', source: UserIcon, href: '/customers' },
];
const settings = { id: 'settings', label: 'Cài đặt', source: AdjustmentsHorizontalIcon, href: '/settings' };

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
