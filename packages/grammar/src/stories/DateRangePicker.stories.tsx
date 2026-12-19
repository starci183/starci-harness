import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = {
  title: 'Forms/DateRangePicker',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.DateRangePicker
        label="Kỳ đối soát doanh thu"
        description="Chọn ngày bắt đầu và ngày kết thúc kỳ đối soát."
        startName="fromDate"
        endName="toDate"
      />
    </G.Stack>
  ),
};

export const States: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.DateRangePicker
        label="Khoảng thời gian khuyến mãi"
        errorMessage="Ngày kết thúc không được nhỏ hơn ngày bắt đầu."
        isRequired
      />
      <G.DateRangePicker label="Kỳ lương đã chốt" isDisabled />
      <G.SurfaceCard label="Bộ lọc kỳ báo cáo">
        <G.DateRangePicker label="Khoảng ngày xuất dữ liệu" />
      </G.SurfaceCard>
    </G.Stack>
  ),
};

export const Loading: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.DateRangePicker label="Kỳ đối soát doanh thu" description="Đang tải kỳ báo cáo mặc định." isLoading />
    </G.Stack>
  ),
};
