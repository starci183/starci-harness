import type { ReactNode } from 'react';
import { HeroArrowPath as ArrowPathIcon, HeroChatBubbleLeftEllipsis as ChatBubbleLeftEllipsisIcon, HeroStar as StarIcon } from '../../../core/leaf/Icon/heroicons.js';
import { HeroUser as UserIcon } from '../../heroicons.js';
import { BottomNav, Sidebar, WorkspaceShell } from '../../../common/index.js';

const places = [
  { id: 'road', label: 'Học', source: StarIcon, href: '/' },
  { id: 'review', label: 'Ôn tập', source: ArrowPathIcon, href: '/on-tap' },
  { id: 'mia', label: 'Hỏi Mia', source: ChatBubbleLeftEllipsisIcon, href: '/hoi-mia' },
  { id: 'me', label: 'Tôi', source: UserIcon, href: '/toi' },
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
