import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';
import * as G from '../common/index.js';
import { noop } from './fixtures.js';

/**
 * Where an `Alert` stands on Core: in the open it is a white raised card, on any white card (a surface card, a list card, an accordion card, a table) it has no box, inside an overlay a neutral grey box. In all
 * the title is ink, the words muted and only the glyph keeps the tone; a negative alert's way out stays filled.
 */
const meta: Meta = { title: 'Overlays/Alert grounds', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Banners = () => (
  <G.Stack gap="row">
    <G.Alert tone="cautionary" title="Kiểm tra điều khoản" description="Một số gói cá nhân không cho dùng qua phần mềm khác." />
    <G.Alert tone="informative" title="Đang đồng bộ danh bạ" description="Thường xong trong vài phút." action={{ label: 'Xem tiến độ', onAction: noop }} dismissLabel="Đóng" />
    <G.Alert tone="negative" title="Kết nối đã ngắt" description="Tin mới của khách chưa về." action={{ label: 'Kết nối lại', onAction: noop }} secondaryAction={{ label: 'Để sau', onAction: noop }} />
    <G.Alert tone="affirmative" title="Đã lưu" description="Thay đổi áp dụng từ bây giờ." action={{ label: 'Gỡ kết nối', onAction: noop, isDestructive: true }} />
    <G.Alert tone="neutral" title="Chưa có lịch chạy" />
  </G.Stack>
);

export const InTheOpen: Story = { render: () => <Banners /> };
export const InASurface: Story = { render: () => <G.SurfaceCard><Banners /></G.SurfaceCard> };
export const Loading: Story = { render: () => <G.SurfaceCard><G.Alert isLoading title="Kiểm tra điều khoản" description="Một số gói cá nhân không cho dùng qua phần mềm khác." /></G.SurfaceCard> };

const Note = () => <G.Alert tone="cautionary" title="Lời thầy" description="Dòng CV nói chịu tải cao nhưng probe chỉ thử 50 request." />;
const ROW = { id: 'row', title: 'Hàng đợi gửi lại chịu tải cao', description: 'Trả 18 thg 12, 2026' };

/** Every white card is one ground: an alert in a list row's detail, an open fold, a table's empty body or a surface card draws no box; in the open, and in the detail of a list that is only read, it is the raised card. */
export const OnEveryCard: Story = {
  render: () => (
    <G.Stack gap="section">
      <div data-case="open"><Note /></div>
      <div data-case="flat surface card"><G.SurfaceCard><Note /></G.SurfaceCard></div>
      <div data-case="flat list card"><G.Section kind="list" title="List card" items={[{ ...ROW, action: { label: 'Sửa', press: noop }, detail: <Note /> }]} empty={null} /></div>
      <div data-case="open read list"><G.Section kind="list" title="List that is only read" items={[{ ...ROW, detail: <Note /> }]} empty={null} /></div>
      <div data-case="flat accordion card"><G.Accordion label="Fold" defaultExpandedIds={['a']} items={[{ id: 'a', title: 'Fold', content: <Note /> }]} /></div>
      <div data-case="flat table card"><G.DataTable label="Table" columns={[{ id: 'name', label: 'Name', isRowHeader: true }]} rows={[{ id: 'a' }]} renderCell={() => <Note />} emptyContent={null} /></div>
      <div data-case="nested list"><G.Section kind="list" title="A list in a row" items={[{ ...ROW, action: { label: 'Sửa', press: noop }, detail: <G.Section kind="list" ariaLabel="Inner" items={[{ id: 'in', title: 'Inner row', href: '#in' }]} empty={null} /> }]} empty={null} /></div>
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelectorAll('.starci-core-alert')).toHaveLength(6));
    if (canvasElement.querySelector('[data-grammar-family="core"]') === null && canvasElement.closest('[data-grammar-family="core"]') === null) return;
    const looks = [...canvasElement.querySelectorAll<HTMLElement>('[data-case]')].flatMap((part) => {
      const alert = part.querySelector('.starci-core-alert');
      if (alert === null) return [];
      const style = getComputedStyle(alert);
      const isFlat = style.boxShadow === 'none' && style.paddingInlineStart === '0px' && style.backgroundColor === 'rgba(0, 0, 0, 0)';
      return [`${part.dataset.case ?? ''}: ${isFlat ? 'flat' : 'box'}`];
    });
    await expect(looks).toEqual(['open: box', 'flat surface card: flat', 'flat list card: flat', 'open read list: box', 'flat accordion card: flat', 'flat table card: flat']);
    const inner = canvasElement.querySelector('[data-case="nested list"] .starci-core-section-list .starci-core-section-list');
    await expect(inner === null ? '' : getComputedStyle(inner).boxShadow).toBe('none');
  },
};

export const AlertHostGround: Story = {
  render: () => (
    <G.Stack gap="row">
      <G.Alert
        tone="informative"
        title="Workspace sync ready"
        description="Review the updated billing rules before publishing."
        action={{ label: 'Review changes', onAction: () => undefined }}
      />
      <G.Alert
        tone="affirmative"
        title="Deployment live"
        description="All health checks passed on production."
        action={{ label: 'Open release', onAction: () => undefined }}
      />
      <G.Alert
        tone="cautionary"
        title="API key expiring"
        description="Rotate the webhook secret within 7 days."
        action={{ label: 'Rotate key', onAction: () => undefined }}
      />
      <G.Alert
        tone="negative"
        title="Sync paused"
        description="The upstream token was revoked."
        action={{ label: 'Disconnect', isDestructive: true, onAction: () => undefined }}
      />
    </G.Stack>
  ),
};

/* Both modes at 390. */
const PHONE390 = {
  parameters: { viewport: { options: { phone390: { name: 'Phone 390 x 844', styles: { width: '390px', height: '844px' }, type: 'mobile' } } } },
  globals: { viewport: { value: 'phone390', isRotated: false } },
} as const;

/** A row banner's chevron stands halfway down the banner. */
const RowBanner = () => (
  <G.Alert tone="negative" title="Phát hành v2.4.0 có 2 phần lỗi" description="ESLint FE" action={{ kind: 'row', label: 'Mở lượt chạy của gate', href: '#gate' }} />
);
export const RowChevronLight: Story = {
  parameters: { ...PHONE390.parameters },
  globals: { ...PHONE390.globals, grammarTheme: 'light' },
  render: () => <RowBanner />,
};
export const RowChevronDark: Story = {
  parameters: { ...PHONE390.parameters },
  globals: { ...PHONE390.globals, grammarTheme: 'dark' },
  render: () => <RowBanner />,
};
