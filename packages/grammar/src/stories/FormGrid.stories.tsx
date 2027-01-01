import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';

/**
 * FormGrid: rows of fields aligned on the control line. Each story draws the field anatomy order (label, control,
 * description) and neighbouring controls of one row sharing their top edge and height, whatever their neighbours carry.
 */
const meta: Meta = {
  title: 'Forms/Form grid',
};
export default meta;

type Story = StoryObj;

const labels = { copyLabel: 'Copy', copiedLabel: 'Copied', copyErrorLabel: 'Could not copy' } as const;
const planOptions: ReadonlyArray<G.ListOption> = [
  { id: 'sandbox', label: 'Sandbox' },
  { id: 'live', label: 'Live' },
];

const SettingsGrid = () => (
  <G.Grid kind="form">
    <G.Input id="grid-account" name="account" label="Account name" defaultValue="Main account" description="Shown on the payment page." />
    <G.Select label="Environment" options={planOptions} defaultValue="live" />
    <G.NumberField label="Retry attempts" defaultValue={3} />
    <G.CopyField label="Webhook URL" value="https://hooks.example.com/api/v2/payments/26465cdf9a0b" description="Paste it into the provider." {...labels} />
    <G.CopyField masked label="API key" lastFour="4387" onCopy={() => 'key_example_4387'} {...labels} />
    <G.Input id="grid-bank" name="bank" label="Bank account" defaultValue="12-34" errorMessage="Enter the full account number." />
  </G.Grid>
);

/** Two columns: a description, an error or a missing description in one field never moves its neighbour's control. */
export const ControlLine: Story = {
  name: 'Control line (2 columns)',
  render: () => (
    <div style={{ maxWidth: 720 }}>
      <SettingsGrid />
    </div>
  ),
};

/** Inside a narrow owner the grid is one column at every viewport: the container decides, never the device. */
export const NarrowOwner: Story = {
  name: 'Narrow owner (1 column)',
  render: () => (
    <div style={{ maxWidth: 360 }}>
      <SettingsGrid />
    </div>
  ),
};

/** The two-column breakpoint is a 31rem container: a form inside a reading measure in a card (511px) holds two columns. */
export const CardReadingMeasure: Story = {
  name: 'Card reading measure, 511px (2 columns)',
  render: () => (
    <div style={{ maxWidth: 511 }}>
      <SettingsGrid />
    </div>
  ),
};

/** The form measure (30rem = 480px) stays one column. */
export const FormMeasure: Story = {
  name: 'Form measure, 480px (1 column)',
  render: () => (
    <div style={{ maxWidth: 480 }}>
      <SettingsGrid />
    </div>
  ),
};

/** The same row with every field loading: the skeletons keep the control line. */
export const Skeleton: Story = {
  render: () => (
    <div style={{ maxWidth: 720 }}>
      <G.Grid kind="form">
        <G.Input id="grid-skeleton-account" name="account" label="Account name" description="Shown on the payment page." isLoading />
        <G.CopyField label="Webhook URL" value="https://hooks.example.com/26465cdf" {...labels} isLoading />
      </G.Grid>
    </div>
  ),
};

/** Repeated rows of one form: inside a row the fields stand 16 apart, so each name is nearer its own fields than the row before it. */
export const RepeatedRows: Story = {
  render: () => (
    <div style={{ maxWidth: 360 }}>
      <G.Stack gap="section">
        {['Cảnh 1', 'Cảnh 2'].map((name) => (
          <G.Stack key={name} gap="row">
            <G.Heading level={3}>{name}</G.Heading>
            <G.Grid kind="form">
              <G.Input id={`${name}-line`} name={`${name}-line`} label="Lời thoại" defaultValue="Xin chào" />
              <G.Input id={`${name}-seconds`} name={`${name}-seconds`} label="Số giây" defaultValue="8" />
              <G.Input id={`${name}-note`} name={`${name}-note`} label="Ghi chú" />
            </G.Grid>
          </G.Stack>
        ))}
      </G.Stack>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const [first, second] = [...canvasElement.querySelectorAll<HTMLElement>('[data-component="FormGrid"]')];
    const names = [...canvasElement.querySelectorAll('h3')].map((name) => name.getBoundingClientRect());
    const fields = [...(second?.querySelectorAll('[data-component="Input"]') ?? [])].map((field) => field.getBoundingClientRect());
    const before = (names[1]?.top ?? 0) - (first?.getBoundingClientRect().bottom ?? 0);
    const between = fields.slice(1).map((box, index) => Math.round(box.top - (fields[index]?.bottom ?? 0)));
    await expect(between).toEqual([16, 16]);
    await expect((fields[0]?.top ?? 0) - (names[1]?.bottom ?? 0)).toBeLessThan(before);
  },
};

/** A field left alone on its row takes the row, so three fields leave no hole; on a narrow owner every field has its row. */
export const OddCounts: Story = {
  render: () => (
    <div style={{ maxWidth: 720 }}>
      <G.Stack gap="section">
        {[1, 3, 5].map((count) => (
          <G.Grid key={count} kind="form">
            {['Name', 'Phone', 'Address', 'City', 'Note'].slice(0, count).map((label) => <G.Input key={label} id={`odd-${count}-${label}`} name={label} label={label} />)}
          </G.Grid>
        ))}
        <G.Grid kind="form">
          <G.Input id="odd-loading-name" name="name" label="Name" isLoading />
          <G.Input id="odd-loading-phone" name="phone" label="Phone" isLoading />
          <G.Input id="odd-loading-address" name="address" label="Address" isLoading />
        </G.Grid>
      </G.Stack>
    </div>
  ),
};
