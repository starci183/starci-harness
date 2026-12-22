import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { noop } from './fixtures.js';

/**
 * Where an `Alert` stands on Core: in the open it is a white raised card, inside a surface or an overlay a neutral grey box. In both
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
