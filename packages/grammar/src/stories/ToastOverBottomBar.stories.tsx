import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';
import { BellGlyph, BookGlyph, HomeGlyph } from './fixtures.js';

/**
 * A TOAST AND THE PHONE'S BOTTOM BAR. The toasts stand over a `BottomNav`, never on it, and come down to the page inset when the shell draws none. An error stays until it is
 * closed, so on the bar it would shut the reader out of every place.
 */
const meta: Meta = { title: 'Overlays/Toast over the bottom bar', parameters: { grammar: { bleed: true } } };
export default meta;
type Story = StoryObj;

const PLACES = [
  { id: 'home', label: 'Hôm nay', href: '#home', source: HomeGlyph },
  { id: 'learn', label: 'Bài học', href: '#learn', source: BookGlyph },
  { id: 'news', label: 'Tin mới', href: '#news', source: BellGlyph },
];

const Shell = ({ viewport, bar }: { readonly viewport: 'fixed' | 'flow'; readonly bar: boolean }) => {
  const [queue] = useState(() => {
    const one = G.createToastQueue();
    one.add({ title: 'Đã lưu bài', tone: 'affirmative', timeout: 0 });
    one.add({ title: 'Chưa gửi được câu trả lời', description: 'Mạng đang chập chờn.', tone: 'negative', action: { label: 'Gửi lại', onAction: () => undefined } });
    return one;
  });
  const shell = {
    viewport,
    primaryLabel: 'Bài học',
    header: <G.TopBar brand="Lớp học" />,
    navigation: <G.Sidebar label="Các nơi" groups={[{ id: 'places', items: PLACES }]} selectedKey="learn" />,
    navigationLabel: 'Các nơi',
    navigationVisibility: 'wide',
    primary: <G.Page><G.Stack gap="row">{Array.from({ length: 30 }, (_, index) => <G.Text key={index} role="body">{`Câu ${String(index + 1)} trên 30`}</G.Text>)}</G.Stack></G.Page>,
  } as const;
  return (
    <>
      {bar ? <G.WorkspaceShell {...shell} compactNavigation={<G.BottomNav items={PLACES} selectedKey="learn" />} compactNavigationLabel="Các nơi" /> : <G.WorkspaceShell {...shell} />}
      <G.Toaster label="Thông báo" dismissLabel="Bỏ thông báo" queue={queue} />
    </>
  );
};

export const FixedShell: Story = { render: () => <Shell viewport="fixed" bar /> };
export const FlowingPage: Story = { render: () => <Shell viewport="flow" bar /> };
export const WithoutBar: Story = { render: () => <Shell viewport="fixed" bar={false} /> };
