import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = {
  title: 'Forms/DatePicker',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.DatePicker label="Ngày hẹn tư vấn" description="Chọn ngày làm việc còn trống trong tháng." />
      <G.DatePicker label="Ngày xuất hoá đơn" isRequired />
    </G.Stack>
  ),
};

export const States: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.DatePicker label="Ngày bắt đầu chiến dịch" errorMessage="Vui lòng chọn ngày bắt đầu hợp lệ." />
      <G.DatePicker label="Ngày chốt báo cáo quý" isDisabled description="Kỳ báo cáo đã được khoá." />
      <G.SurfaceCard label="Lịch hẹn trên thẻ">
        <G.DatePicker label="Ngày bàn giao đơn hàng" />
      </G.SurfaceCard>
    </G.Stack>
  ),
};

export const Loading: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.DatePicker label="Ngày hẹn tư vấn" description="Đang đồng bộ lịch trống." isLoading />
    </G.Stack>
  ),
};
