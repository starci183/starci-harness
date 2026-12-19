import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = {
  title: 'Forms/DateField',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.DateField label="Ngày giao hàng dự kiến" description="Định dạng ngày theo múi giờ Việt Nam." />
      <G.DateField label="Thời hạn xác nhận" granularity="minute" isRequired />
    </G.Stack>
  ),
};

export const States: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.DateField label="Ngày hiệu lực hợp đồng" errorMessage="Ngày hiệu lực phải từ hôm nay trở đi." />
      <G.DateField label="Ngày khoá sổ kế toán" isDisabled description="Chỉ quản trị viên tài chính được thay đổi." />
      <G.SurfaceCard label="Trong thẻ bề mặt">
        <G.DateField label="Ngày kiểm kho định kỳ" description="Tự động chuyển sang nền phụ khi đứng trong thẻ." />
      </G.SurfaceCard>
    </G.Stack>
  ),
};

export const Loading: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.DateField label="Ngày giao hàng dự kiến" description="Đang tải dữ liệu lịch vận hành." isLoading />
    </G.Stack>
  ),
};
