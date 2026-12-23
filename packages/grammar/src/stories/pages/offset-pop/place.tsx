import type { ReactNode } from 'react';
import { TablerStar as IconStar } from '../../../core/leaf/Icon/tabler.js';
import { TablerRefresh as IconRefresh } from '../../../core/leaf/Icon/tabler.js';
import { TablerMessageDots as IconMessageDots } from '../../../core/leaf/Icon/tabler.js';
import { TablerUser as IconUser } from '../../../core/leaf/Icon/tabler.js';
import { BottomNav, Sidebar, WorkspaceShell } from '../../../common/index.js';

const places = [
  { id: 'road', label: 'Học', source: IconStar, href: '/' },
  { id: 'review', label: 'Ôn tập', source: IconRefresh, href: '/on-tap' },
  { id: 'mia', label: 'Hỏi Mia', source: IconMessageDots, href: '/hoi-mia' },
  { id: 'me', label: 'Tôi', source: IconUser, href: '/toi' },
];

/** The shell of every place: four places under the thumb, the same four in a rail on a desk. */
export const Place = ({ at, children }: { readonly at: string; readonly children: ReactNode }) => (
  <WorkspaceShell
    viewport="fixed"
    primaryLabel="Nội dung"
    navigation={<Sidebar label="Các nơi" groups={[{ id: 'places', items: places }]} selectedKey={at} />}
    navigationLabel="Các nơi"
    navigationVisibility="wide"
    compactNavigation={<BottomNav items={places} selectedKey={at} />}
    compactNavigationLabel="Các nơi"
    primary={children}
  />
);
