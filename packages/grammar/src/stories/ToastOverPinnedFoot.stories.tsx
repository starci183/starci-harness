import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';
import { BellGlyph, BookGlyph, HomeGlyph } from './fixtures.js';

/**
 * A TOAST AND THE PINNED FOOT OF A PAGE. A chat's composer and a `PinnedActionBar` stand at the foot of a phone's screen, and the reader's next press is there. The toasts leave
 * the foot to them and stand under the top bar; with only a `BottomNav` at the foot they stand over it, as before.
 */
const meta: Meta = { title: 'Overlays/Toast over a pinned foot', parameters: { grammar: { bleed: true } } };
export default meta;
type Story = StoryObj;

const PLACES = [
  { id: 'home', label: 'Hôm nay', href: '#home', source: HomeGlyph },
  { id: 'work', label: 'Trò chuyện', href: '#work', source: BookGlyph },
  { id: 'news', label: 'Tin mới', href: '#news', source: BellGlyph },
];
const LINES = ['Còn 20 chậu lan không em?', 'Dạ bên em còn đủ.', 'Giao trước 15:00 nhé.', 'Dạ, em ghi lại rồi ạ.'];

const useRefused = () => useState(() => {
  const one = G.createToastQueue();
  one.add({ title: 'Đã sao chép lời nhắn', tone: 'affirmative', timeout: 0 });
  one.add({ title: 'Chưa gửi được. Thử lại sau ít phút.', tone: 'negative' });
  return one;
})[0];

const Composer = () => (
  <G.Textarea label="Trả lời" isLabelHidden placeholder="Viết câu trả lời" onSubmitShortcut={() => undefined} send={{ label: 'Gửi', onPress: () => undefined }} />
);

const Chat = () => (
  <G.ChatFrame label="Trò chuyện với Anh Bảy" header={<G.PaneHeader title="Anh Bảy" mark={<G.Avatar name="Anh Bảy" size="md" />} />} footer={<Composer />}>
    {LINES.map((body, index) => <G.MessageBubble key={body} {...(index % 2 === 0 ? { author: 'Anh Bảy' } : { side: 'outgoing' as const })} avatar={<G.Avatar name={index % 2 === 0 ? 'Anh Bảy' : 'Cửa hàng'} size="md" />} meta={`08:0${String(index)}`} body={body} />)}
  </G.ChatFrame>
);

const Lines = () => <G.Stack gap="row">{Array.from({ length: 30 }, (_, index) => <G.Text key={index} role="body">{`Món ${String(index + 1)} trên 30`}</G.Text>)}</G.Stack>;

const Shell = ({ children, viewport = 'fixed' }: { readonly children: React.ReactNode; readonly viewport?: 'fixed' | 'flow' }) => (
  <>
    <G.WorkspaceShell
      viewport={viewport}
      primaryLabel="Trò chuyện"
      header={<G.TopBar brand="Cửa hàng" />}
      navigation={<G.Sidebar label="Các nơi" groups={[{ id: 'places', items: PLACES }]} selectedKey="work" />}
      navigationLabel="Các nơi"
      navigationVisibility="wide"
      compactNavigation={<G.BottomNav items={PLACES} selectedKey="work" />}
      compactNavigationLabel="Các nơi"
      primary={children}
    />
    <G.Toaster label="Thông báo" dismissLabel="Bỏ thông báo" queue={useRefused()} />
  </>
);

const Bar = () => <G.PinnedActionBar label="Đặt hàng"><G.Button variant="primary" width="fill" onPress={() => undefined}>Đặt hàng</G.Button></G.PinnedActionBar>;

const chatPage = <G.Page chrome="panes"><G.PaneGrid label="Trò chuyện" areas={['chat']}><G.Pane area="chat" label="Trò chuyện với Anh Bảy" content="chat"><Chat /></G.Pane></G.PaneGrid></G.Page>;

export const ChatComposer: Story = { render: () => <Shell>{chatPage}</Shell> };
export const PinnedBar: Story = { render: () => <Shell viewport="flow"><G.Page><Lines /><Bar /></G.Page></Shell> };
export const BottomNavAlone: Story = { render: () => <Shell><G.Page><Lines /></G.Page></Shell> };
export const ChatInADrawer: Story = {
  render: () => <Shell><G.Page><Lines /></G.Page><G.Drawer isOpen onOpenChange={() => undefined} title="Anh Bảy" bodyInset="none"><Chat /></G.Drawer></Shell>,
};
