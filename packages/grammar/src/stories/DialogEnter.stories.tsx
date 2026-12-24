import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test';
import * as G from '../common/index.js';

/** Enter in the only field of a dialog presses its main command, as in a one-field form: never while it is locked or busy, never from a text of several lines. */
const meta: Meta = { title: 'Overlays/Dialog enter', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

type Kind = 'one' | 'long' | 'two' | 'form';

const Editor = ({ kind = 'one', isBusyAfter = false }: { readonly kind?: Kind; readonly isBusyAfter?: boolean }) => {
  const [name, setName] = useState('');
  const [sent, setSent] = useState<readonly string[]>([]);
  const send = () => setSent((before) => [...before, name]);
  const isBusy = isBusyAfter && sent.length > 0;
  const field = <G.Input id="name" name="name" label="Tên" value={name} onValueChange={setName} />;
  return (
    <>
      <G.Text>{`Đã gửi ${sent.length}: ${sent.join(', ')}`}</G.Text>
      <G.Dialog
        isOpen
        onOpenChange={() => {}}
        title="Đổi tên"
        closeLabel="Đóng"
        footer={
          <>
            <G.Button variant="border">Huỷ</G.Button>
            {kind === 'form'
              ? <G.Button variant="primary" type="submit" form="rename">Lưu</G.Button>
              : <G.Button variant="primary" isPending={isBusy} isDisabled={name === ''} onPress={send}>Lưu</G.Button>}
          </>
        }
      >
        {kind === 'form' ? <G.Form id="rename" label="Đổi tên" onSubmit={send}>{field}</G.Form> : kind === 'long' ? <G.Textarea id="name" name="name" label="Tên" value={name} onValueChange={setName} /> : field}
        {kind === 'two' ? <G.Input id="role" name="role" label="Vai trò" /> : null}
      </G.Dialog>
    </>
  );
};

const type = async (words: string) => {
  const field = await within(document.body).findByLabelText('Tên');
  await userEvent.type(field, words);
  return field;
};
const settle = () => new Promise((done) => { setTimeout(done, 60); });
const said = (text: string) => expect(document.body.textContent).toContain(text);

/** Nothing typed: the command is locked and Enter does nothing. Typed: Enter sends the value once, and the busy command does not send again. */
export const OneField: Story = {
  render: () => <Editor isBusyAfter />,
  play: async () => {
    await type('{Enter}');
    await settle();
    await said('Đã gửi 0');
    const field = await type('Lan{Enter}');
    await waitFor(() => said('Đã gửi 1: Lan'));
    fireEvent.keyDown(field, { key: 'Enter' });
    await settle();
    await said('Đã gửi 1: Lan');
  },
};

/** Enter that ends a composed word is the keyboard's, not the dialog's. */
export const Composing: Story = {
  render: () => <Editor />,
  play: async () => {
    const field = await type('Lan');
    fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
    await settle();
    await said('Đã gửi 0');
  },
};

/** A text of several lines keeps Enter for a new line. */
export const LongText: Story = {
  render: () => <Editor kind="long" />,
  play: async () => {
    const field = await type('Lan{Enter}Nguyễn');
    await settle();
    await said('Đã gửi 0');
    await expect((field as HTMLTextAreaElement).value).toBe('Lan\nNguyễn');
  },
};

/** Two fields: Enter in one never sends a half-filled dialog. */
export const TwoFields: Story = {
  render: () => <Editor kind="two" />,
  play: async () => { await type('Lan{Enter}'); await settle(); await said('Đã gửi 0'); },
};

/** A dialog whose body is a form keeps the form's own submit, once. */
export const WithForm: Story = {
  render: () => <Editor kind="form" />,
  play: async () => { await type('Lan{Enter}'); await waitFor(() => said('Đã gửi 1: Lan')); await settle(); await said('Đã gửi 1: Lan'); },
};
