import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, waitFor } from 'storybook/test';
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

const WrongCodeDemo = () => {
  const [code, setCode] = useState('482913');
  const [isWrong, setIsWrong] = useState(true);
  return (
    <G.Stack gap="row" measure="form">
      <G.OtpInput
        id="otp-wrong"
        name="otpWrong"
        label="Verification code"
        description="Six digits, sent to al•••@example.com."
        autoFocus
        value={code}
        onValueChange={(next) => { setCode(next); setIsWrong(false); }}
        {...(isWrong ? { errorMessage: 'This code has expired. Ask for a new one.' } : {})}
      />
      <G.Button onPress={() => { setCode(''); setIsWrong(false); }}>Send a new code</G.Button>
    </G.Stack>
  );
};

/** The app holds the code: a wrong one says what is wrong under the cells, a new one empties them, and the cursor stands in the first empty cell from the start. */
export const WrongCode: Story = { render: () => <WrongCodeDemo /> };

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

const WRITTEN = ['123 456', '123-456', ' 123456'] as const;

/** A code is pasted as the message writes it: a space, a dash or a space before it goes, and the six digits fill the six cells. Words fill nothing. */
export const PasteAsWritten: Story = {
  render: () => (
    <G.Stack gap="row" measure="form">
      {[...WRITTEN, 'hello'].map((text, index) => <G.OtpInput key={text} id={`otp-paste-${index}`} name={`otpPaste${index}`} label={`Paste "${text}"`} />)}
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    const inputs = [...canvasElement.querySelectorAll<HTMLInputElement>('input')];
    for (const [index, text] of [...WRITTEN, 'hello'].entries()) {
      const input = inputs[index];
      if (input === undefined) throw new Error(`no field for "${text}"`);
      input.focus();
      await userEvent.paste(text);
      await expect(input.value).toBe(text === 'hello' ? '' : '123456');
    }
  },
};

/** The code is the one thing of the step: cells, help and error in the middle of the column, a long error wraps under the cells and moves none of them. */
export const InTheMiddle: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.OtpInput id="otp-mid" name="otpMid" label="Code" isLabelHidden align="center" description="Checking the code…" />
      <G.OtpInput id="otp-mid-error" name="otpMidError" label="Code" isLabelHidden align="center" defaultValue="482913" errorMessage="This code is wrong. You can try 2 more times, then ask for a new one and read the last message." />
      <G.OtpInput id="otp-mid-loading" name="otpMidLoading" label="Code" isLabelHidden align="center" isLoading />
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    const middles = [...canvasElement.querySelectorAll<HTMLElement>('.input-otp__group')].map((group) => { const box = group.getBoundingClientRect(); return Math.round(box.left + box.width / 2); });
    await expect(new Set(middles).size).toBe(1);
    await expect(canvasElement.querySelector('[role="alert"]')?.textContent).toContain('This code is wrong');
  },
};

/** The same label, control, help and error as an Input, line for line, in every state. */
export const BesideAnInput: Story = {
  render: () => (
    <G.Grid kind="form">
      <G.Input id="beside-input" name="besideInput" label="Email address" description="Where the code went." />
      <G.OtpInput id="beside-otp" name="besideOtp" label="Verification code" description="Six digits." />
      <G.Input id="beside-input-error" name="besideInputError" label="Email address" errorMessage="No account has this address." />
      <G.OtpInput id="beside-otp-error" name="besideOtpError" label="Verification code" defaultValue="482913" errorMessage="This code has expired." />
      <G.Input id="beside-input-loading" name="besideInputLoading" label="Email address" description="Where the code went." isLoading />
      <G.OtpInput id="beside-otp-loading" name="besideOtpLoading" label="Verification code" description="Six digits." isLoading />
    </G.Grid>
  ),
};

export const Loading: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.OtpInput id="otp-loading" name="otpLoading" label="Mã xác thực 6 chữ số" isLoading />
    </G.Stack>
  ),
};
