import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = {
  title: 'Forms/TimeField',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.TimeField label="Giờ mở cửa chi nhánh" description="Hiển thị theo định dạng 24 giờ." hourCycle={24} />
      <G.TimeField label="Giờ chốt đơn cuối ngày" granularity="minute" isRequired />
    </G.Stack>
  ),
};

export const States: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.TimeField label="Giờ gửi báo cáo tự động" errorMessage="Giờ gửi phải nằm trong khung 06:00 đến 22:00." />
      <G.TimeField label="Giờ sao lưu hệ thống" isDisabled description="Cố định theo lịch bảo trì." />
      <G.SurfaceCard label="Khung giờ trong thẻ">
        <G.TimeField label="Giờ nhận ca sáng" hourCycle={24} />
      </G.SurfaceCard>
    </G.Stack>
  ),
};

export const Loading: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.TimeField label="Giờ mở cửa chi nhánh" description="Đang tải lịch hoạt động." isLoading />
    </G.Stack>
  ),
};
