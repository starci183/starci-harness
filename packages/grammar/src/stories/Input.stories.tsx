import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = {
  title: 'Forms/Input',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.Input id="input-workspace-name" name="workspaceName" label="Tên không gian làm việc" placeholder="Chuỗi Cà Phê Sài Gòn" />
      <G.Input id="input-email" name="email" kind="email" label="Email nhận báo cáo" defaultValue="vanhanh@nivo.vn" />
      <G.Input id="input-password" name="password" kind="password" label="Mật khẩu xác thực" defaultValue="MatKhauAnToan123" />
    </G.Stack>
  ),
};

export const States: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.Input
        id="input-error"
        name="phone"
        kind="tel"
        label="Số điện thoại hotline"
        defaultValue="090"
        errorMessage="Số điện thoại chưa đủ 10 chữ số."
      />
      <G.Input
        id="input-readonly"
        name="webhook"
        label="Địa chỉ Webhook"
        defaultValue="https://api.nivo.vn/hooks/orders"
        isReadOnly
        isCopyable
        copyLabel="Sao chép địa chỉ Webhook"
      />
      <G.Input id="input-disabled" name="slug" label="Định danh miền phụ" defaultValue="saigon-coffee" isDisabled />
      <G.SurfaceCard label="Trường nhập trong thẻ">
        <G.Input id="input-surface" name="branch" label="Tên chi nhánh" placeholder="Chi nhánh Quận 3" />
      </G.SurfaceCard>
    </G.Stack>
  ),
};

export const Loading: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.Input id="input-loading" name="workspaceName" label="Tên không gian làm việc" description="Đang tải thông tin doanh nghiệp." isLoading />
    </G.Stack>
  ),
};
