import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';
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

/**
 * The six cells stand wherever the field does, with nothing over them: alone, in a row that centres, in a dialog, in the narrowest column of a phone (they give way, never scroll), at the door
 * of an app. None of them is cut and the field is never wider than its column.
 */
export const Centred: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <G.Stack gap="section">
      <G.OtpInput id="otp-alone" name="otpAlone" label="Alone" />
      <G.Cluster gap="inline" justify="center"><G.OtpInput id="otp-cluster" name="otpCluster" label="In a centred row" /></G.Cluster>
      <G.Dialog presentation="inline" title="Confirm it is you"><G.OtpInput id="otp-dialog" name="otpDialog" label="In a dialog" /></G.Dialog>
      <div style={{ inlineSize: 240 }}>
        <G.Stack gap="row">
          <G.OtpInput id="otp-narrow" name="otpNarrow" label="In 240" />
          <G.OtpInput id="otp-narrow-loading" name="otpNarrowLoading" label="In 240" isLoading />
        </G.Stack>
      </div>
      <G.EntryFrame layout="centred" label="Enter the code" footer={null}>
        <G.EntryHead title="Enter the code" description="Sent to alex@example.com" />
        <G.Form label="Code"><G.OtpInput id="otp-entry" name="otpEntry" label="Code" /><G.Button type="submit" variant="primary" width="fill">Continue</G.Button></G.Form>
      </G.EntryFrame>
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelectorAll('.input-otp__slot').length).toBe(30));
    for (const field of canvasElement.querySelectorAll<HTMLElement>('[data-component="OtpInput"]:has(input)')) {
      const box = field.getBoundingClientRect();
      const group = field.querySelector('.input-otp__group');
      if (group === null) throw new Error('no cells');
      await expect(group.getBoundingClientRect().right).toBeLessThanOrEqual(box.right + 0.5);
      await expect(field.querySelector('button')).toBeNull();
    }
  },
};
