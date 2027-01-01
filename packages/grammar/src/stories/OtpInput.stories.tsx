import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent } from 'storybook/test';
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
