import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = {
  title: 'Forms/NumberField',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.NumberField label="Số lượng nhân sự vận hành" defaultValue={12} minValue={1} maxValue={500} />
      <G.NumberField
        label="Ngân sách quảng cáo tháng"
        defaultValue={15000000}
        step={500000}
        formatOptions={{ style: 'currency', currency: 'VND' }}
      />
    </G.Stack>
  ),
};

export const States: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.NumberField
        label="Tỷ lệ chiết khấu"
        defaultValue={0.85}
        maxValue={0.5}
        formatOptions={{ style: 'percent' }}
        errorMessage="Chiết khấu không vượt quá 50%."
      />
      <G.NumberField label="Hạn mức tín dụng mặc định" defaultValue={1000} isDisabled hideSteppers />
      <G.SurfaceCard label="Số lượng trên thẻ">
        <G.NumberField label="Số bàn phục vụ" defaultValue={24} minValue={1} />
      </G.SurfaceCard>
    </G.Stack>
  ),
};

export const Loading: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.NumberField label="Hạn mức AI hàng tháng" description="Đang tải gói dịch vụ hiện tại." isLoading />
    </G.Stack>
  ),
};
