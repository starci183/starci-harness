import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = {
  title: 'Forms/Field',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.Field
        label="Mã chi nhánh nội bộ"
        description="Dùng để đồng bộ chứng từ với phần mềm kế toán."
        control={(attrs) => <input {...attrs} type="text" defaultValue="HCM-Q1-04" />}
      />
      <G.Field
        label="Ghi chú giao nhận"
        isRequired
        control={(attrs) => <input {...attrs} type="text" placeholder="Giao giờ hành chính" />}
      />
    </G.Stack>
  ),
};

export const States: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.Field
        label="Mã số thuế doanh nghiệp"
        errorMessage="Mã số thuế gồm 10 hoặc 13 chữ số."
        control={(attrs) => <input {...attrs} type="text" defaultValue="0312" />}
      />
      <G.Field
        label="Mã định danh hệ thống"
        isDisabled
        description="Không thể chỉnh sửa sau khi kích hoạt."
        control={(attrs) => <input {...attrs} type="text" defaultValue="NIVO-WS-8821" />}
      />
    </G.Stack>
  ),
};

export const Loading: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.Field
        label="Mã chi nhánh nội bộ"
        description="Đang tải cấu hình chi nhánh."
        isLoading
        control={(attrs) => <input {...attrs} type="text" />}
      />
    </G.Stack>
  ),
};
