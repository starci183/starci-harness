import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { noop } from './fixtures.js';

/** A card and two banners inside an open dialog: what each looks like on the overlay. */
const meta: Meta = { title: 'Overlays/Dialog contents' };
export default meta;
type Story = StoryObj;

export const CardAndBanners: Story = {
  render: () => (
    <G.Dialog title="Đơn DH0123" closeLabel="Đóng" isOpen onOpenChange={noop}>
      <G.Stack gap="row">
        <G.SurfaceCard wholeAction={{ kind: 'link', href: '#don', label: 'Mở đơn DH0123' }}>
          <G.Text>Anh Bảy, trại Tấn Dũng</G.Text>
        </G.SurfaceCard>
        <G.Alert tone="informative" title="Đang chờ cân" action={{ label: 'Xem phiếu', onAction: noop }} secondaryAction={{ label: 'Để sau', onAction: noop }} dismissLabel="Đóng" />
        <G.Alert tone="negative" title="Chưa gửi được" action={{ label: 'Gửi lại', onAction: noop }} dismissLabel="Đóng" />
        <G.Alert tone="cautionary" title="Nhắn anh Bảy" actions={[{ label: 'Zalo', onAction: noop }, { label: 'Tin nhắn', onAction: noop }]} />
      </G.Stack>
    </G.Dialog>
  ),
};
