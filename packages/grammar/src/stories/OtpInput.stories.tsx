import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = {
  title: 'Forms/OtpInput',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.OtpInput id="otp-verify" name="otp" label="Mã xác thực 6 chữ số" defaultValue="482" />
    </G.Stack>
  ),
};

export const States: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.OtpInput id="otp-invalid" name="otpInvalid" label="Mã xác thực đã hết hạn" defaultValue="123456" isInvalid />
      <G.OtpInput id="otp-disabled" name="otpDisabled" label="Mã xác thực đang khoá" defaultValue="000000" isDisabled />
      <G.SurfaceCard label="Xác thực trong thẻ">
        <G.OtpInput id="otp-surface" name="otpSurface" label="Mã OTP từ ứng dụng xác thực" />
      </G.SurfaceCard>
    </G.Stack>
  ),
};

export const Loading: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.OtpInput id="otp-loading" name="otpLoading" label="Mã xác thực 6 chữ số" isLoading />
    </G.Stack>
  ),
};
