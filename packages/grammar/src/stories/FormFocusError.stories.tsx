import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { Button, Form, Input, Stack } from '../core/index.js';

const meta: Meta = { title: 'Forms/Form focus on error' };
export default meta;

/** The app validates: it passes the errors after the submit. */
const AppValidates = () => {
  const [isBad, setBad] = useState(false);
  const error = isBad ? { isInvalid: true, errorMessage: 'Chưa đúng.' } : {};
  return (
    <Form onSubmit={() => setBad(true)}>
      <Stack gap="row">
        <Input id="ten" name="ten" label="Tên" defaultValue="anh Bảy" />
        <Input id="trai" name="trai" label="Trại" {...error} />
        <Input id="don" name="don" label="Đơn" {...error} />
        <Button type="submit">Gửi</Button>
      </Stack>
    </Form>
  );
};

export const FirstWrongFieldGetsTheFocus: StoryObj = {
  render: () => <AppValidates />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Gửi' }));
    await waitFor(() => expect(canvas.getByLabelText('Trại')).toHaveFocus());
    await userEvent.click(canvas.getByLabelText('Đơn'));
    await userEvent.keyboard('DH0123');
    await expect(canvas.getByLabelText('Đơn')).toHaveFocus();
  },
};
