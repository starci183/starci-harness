import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

/** contexts/ui/use/list-table/row-opens.yaml (0.37.6): a list row that opens something is pressable as a WHOLE row and ends in a chevron, by `href` or `onPress`; no per-row "View" button. */
const meta: Meta = { title: 'Surfaces/List row navigation' };
export default meta;
type Story = StoryObj;

export const WholeRowAndChevron: Story = {
  render: () => (
    <div style={{ width: 420 }}>
      <G.Section
        kind="list"
        title="Connections"
        items={[
          { id: 'a', title: 'Chat', description: 'Receives customer messages', href: '#chat' },
          { id: 'b', title: 'Email', description: 'Receives customer messages', onPress: () => undefined },
        ]}
        empty={<G.EmptyNotice message="Empty" />}
      />
    </div>
  ),
};

/** 0.37.14: an internal `href` row is a navigation row: the title is NOT link-coloured and has no external icon, the chevron ends the row, the real anchor stays. */
export const InternalHrefHasNoArrow: Story = {
  render: () => (
    <div style={{ width: 420 }}>
      <G.Section
        kind="list"
        title="Documents"
        items={[{ id: 'a', title: 'Introduction to HTTP', description: 'Part 1', href: '/docs/http' }]}
        empty={<G.EmptyNotice message="Empty" />}
      />
    </div>
  ),
};

/** 0.37.14: the external icon belongs to `kind="external"` only; an internal text link has none and keeps the accent colour; `variant="plain"` has neither colour nor icon. */
export const LinkArrowOnlyWhenExternal: Story = {
  render: () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <G.Link href="/in-app">Internal link</G.Link>
      <G.Link href="https://example.com" kind="external">External link</G.Link>
      <G.Link href="/home" variant="plain">Brand</G.Link>
    </div>
  ),
};

/** The row of the page on screen (`isCurrent`): its fill has the item corner in every list host and no divider touches it; a hovered row is the same. */
export const CurrentRow: Story = {
  render: () => (
    <div style={{ width: 360 }}>
      <G.Section
        kind="list"
        title="Guides"
        count={3}
        items={[
          { id: 'a', title: 'Install and first run', href: '#a' },
          { id: 'b', title: 'Block shortcuts with a hook', href: '#b', isCurrent: true },
          { id: 'c', title: 'Write CLAUDE.md', href: '#c' },
        ]}
        empty={<G.EmptyNotice message="Empty" />}
      />
    </div>
  ),
};

/* Both modes at 390. */
const PHONE390 = {
  parameters: { viewport: { options: { phone390: { name: 'Phone 390 x 844', styles: { width: '390px', height: '844px' }, type: 'mobile' } } } },
  globals: { viewport: { value: 'phone390', isRotated: false } },
} as const;

/** A mark beside a title and its description stands on the title's line, with or without facts under them, so the marks of one list keep one place. */
const MarkedRows = () => (
  <G.SurfaceCard>
    <G.Section
      kind="list"
      title="Cần xem"
      items={[
        { id: 'chips', title: 'Quán Sen', description: 'Phát hành v2.4.0 có 2 phần lỗi: ESLint FE', leading: { avatar: { kind: 'logo', name: 'Quán Sen' } }, badges: [{ label: 'Gate có lỗi', tone: 'danger' }], href: '#a' },
        { id: 'plain', title: 'Chợ Phiên', description: 'Test, đã chạy 48 giây. Đang chạy bộ kiểm thử tích hợp', leading: { avatar: { kind: 'logo', name: 'Chợ Phiên' } }, href: '#b' },
        { id: 'detail', title: 'Tủ Sách', description: 'Build app, đã chờ 33 giây', leading: { avatar: { kind: 'logo', name: 'Tủ Sách' } }, detail: <G.Meter label="ESLint" value={44} />, href: '#c' },
      ]}
      empty={<G.EmptyNotice message="Empty" />}
    />
  </G.SurfaceCard>
);
/** Numbered parts: each number stands on its title's line at every width, however many lines the row has; a row with a title alone keeps it in the middle. */
export const NumberOnTitle: Story = {
  parameters: { ...PHONE390.parameters },
  globals: { ...PHONE390.globals },
  render: () => (
    <G.Section
      kind="list"
      title="Ba bước giao cá"
      items={[
        { id: 'a', title: 'Chốt đơn', description: 'Anh Bảy đọc lại đơn DH0123 cho trại Tấn Dũng, rồi chốt số ký và giờ giao trong ngày.', leading: { position: 1 }, meta: { text: 'Đơn DH0123 · 40 kg' }, href: '#a' },
        { id: 'b', title: 'Bắt cá', description: 'Từ 5 giờ sáng.', leading: { position: 2 }, href: '#b' },
        { id: 'c', title: 'Giao cá', leading: { position: 3 }, href: '#c' },
      ]}
      empty={<G.EmptyNotice message="Chưa có bước nào" />}
    />
  ),
};
export const MarkOnWordsLight: Story = {
  parameters: { ...PHONE390.parameters },
  globals: { ...PHONE390.globals, grammarTheme: 'light' },
  render: () => <MarkedRows />,
};
export const MarkOnWordsDark: Story = {
  parameters: { ...PHONE390.parameters },
  globals: { ...PHONE390.globals, grammarTheme: 'dark' },
  render: () => <MarkedRows />,
};
