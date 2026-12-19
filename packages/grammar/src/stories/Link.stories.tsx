import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { noop } from './fixtures.js';

/**
 * Link: native anchor destination carried by text (`inline`, `head`, `plain`) or media, internal or external,
 * current page state, disabled state, and inert region loading (`withRegionInert`).
 */
const meta: Meta = {
  title: 'Leaves/Link',
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj;

export const Variants: Story = {
  render: () => (
    <G.Stack gap="row">
      <G.Text>
        Xem chi tiết trong{' '}
        <G.Link href="#pricing" variant="inline" onFollow={noop}>
          bảng giá dịch vụ năm 2026
        </G.Link>{' '}
        hoặc đọc thêm tại{' '}
        <G.Link href="https://nivo.vn/docs" variant="inline" kind="external" externalHint="(mở trong thẻ mới)">
          tài liệu hướng dẫn
        </G.Link>
        .
      </G.Text>
      <G.Cluster gap="section" align="center">
        <G.Link href="#all-orders" variant="head">
          Xem tất cả đơn hàng
        </G.Link>
        <G.Link href="#current" variant="plain" isCurrent>
          Trang hiện tại
        </G.Link>
        <G.Link href="#uniform" variant="inline" visited="uniform">
          Liên kết đồng nhất
        </G.Link>
        <G.Link href="#disabled" variant="inline" isDisabled>
          Liên kết tạm khoá
        </G.Link>
      </G.Cluster>
    </G.Stack>
  ),
};

export const Loading: Story = {
  render: () => (
    <G.Section title="Liên kết đang tải" isLoading>
      <G.Cluster gap="section" align="center">
        <G.Link href="#pricing" variant="inline">
          Bảng giá dịch vụ
        </G.Link>
        <G.Link href="#all-orders" variant="head">
          Xem tất cả đơn hàng
        </G.Link>
        <G.Link href="#current" variant="plain">
          Trang hiện tại
        </G.Link>
      </G.Cluster>
    </G.Section>
  ),
};
