import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { HeroBell, HeroDocumentDuplicate, HeroMagnifyingGlass, HeroPlus } from '../core/leaf/Icon/heroicons.js';
import { noop } from './fixtures.js';

/**
 * Tooltip: hover and focus annotation anchored to a focusable Grammar control.
 * Covers top, bottom, and end placements (for vertical ribbon controls) across buttons and icon buttons.
 */
const meta: Meta = {
  title: 'Overlays/Tooltip',
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj;

export const Placements: Story = {
  render: () => (
    <G.Cluster gap="section" align="center">
      <G.Tooltip
        placement="top"
        content="Tạo ghi chú mới trong thư mục hiện tại"
        trigger={<G.Button variant="primary" onPress={noop}>Ghi chú mới</G.Button>}
      />
      <G.Tooltip
        placement="bottom"
        content="Sao chép liên kết nội bộ vào bộ nhớ tạm"
        trigger={<G.IconButton variant="border" source={HeroDocumentDuplicate} label="Sao chép liên kết" onPress={noop} />}
      />
      <G.Tooltip
        placement="end"
        content="Cài đặt thông báo cho không gian làm việc"
        trigger={<G.IconButton variant="border" source={HeroBell} label="Thông báo" onPress={noop} />}
      />
    </G.Cluster>
  ),
};

export const VerticalColumn: Story = {
  render: () => (
    <G.Stack gap="inline">
      <G.Tooltip
        placement="end"
        content="Thêm thành viên vào nhóm dự án"
        trigger={<G.IconButton variant="border" source={HeroPlus} label="Thêm thành viên" onPress={noop} />}
      />
      <G.Tooltip
        placement="end"
        content="Mở bảng cấu hình chi nhánh"
        trigger={<G.IconButton variant="border" source={HeroMagnifyingGlass} label="Tìm kiếm" onPress={noop} />}
      />
    </G.Stack>
  ),
};
