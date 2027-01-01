import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

/**
 * A disabled Button's reason where no pointer can hover. A tooltip opens on hover and keyboard focus, so on a touch phone the reason
 * was never seen. Where `(hover: none)` or `(pointer: coarse)` matches, the one description element is drawn as a muted helper line under the
 * button (the field-description style); elsewhere it stays out of sight and the tooltip shows it. In both modes the button and its trigger
 * point at that one element, so a screen reader hears the reason once. Open the story with touch emulation (a phone device in the browser's
 * device toolbar, or Playwright's `hasTouch` with `isMobile`) to see the line.
 */
const meta: Meta = {
  title: 'Controls/Button disabled reason on touch (0.43.1)',
};
export default meta;
type Story = StoryObj;

const noop = () => undefined;
const REASON = 'Pick a plan first.';
const LONG_REASON = 'Add a payment method and accept the terms of service before you can upgrade this workspace to the Team plan.';

/** A form's commit, disabled with its reason, beside its way out; then a long reason and a fill-width submit. */
export const Reasons: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.Cluster gap="inline">
        <G.Button variant="border" onPress={noop}>Back</G.Button>
        <G.Button variant="primary" isDisabled disabledReason={REASON} onPress={noop}>Continue</G.Button>
      </G.Cluster>
      <G.Button variant="border" isDisabled disabledReason={LONG_REASON} onPress={noop}>Upgrade workspace</G.Button>
      <G.Button variant="primary" width="fill" type="submit" isDisabled disabledReason={REASON} onPress={noop}>Create account</G.Button>
    </G.Stack>
  ),
};

const SAVE_REASON = 'Fill in the account number first.';
const Cancel = () => <G.Button onPress={noop}>Cancel</G.Button>;
const Save = ({ width }: { readonly width?: 'fill-narrow' }) => <G.Button variant="primary" isDisabled disabledReason={SAVE_REASON} onPress={noop} {...(width === undefined ? {} : { width })}>Save changes</G.Button>;

/** The two actions of a form on a phone: both at the full width, the way out first and the commit last, the reason in words under the commit. */
export const InAFormFoot: Story = {
  render: () => (
    <G.Dialog title="Bank account" trigger={<G.Button>Open</G.Button>} defaultOpen closeLabel="Close" footer={<G.Cluster gap="inline"><Cancel /><Save /></G.Cluster>}>
      <G.Input id="reason-account" name="account" label="Account number" />
    </G.Dialog>
  ),
};

/** The same pair in every foot a form has. */
export const InEveryFoot: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.Dialog presentation="inline" title="Two buttons" footer={<><Cancel /><Save /></>} />
      <G.Dialog presentation="inline" title="Two buttons in a row" footer={<G.Cluster gap="inline"><Cancel /><Save /></G.Cluster>} />
      <G.Form label="Account">
        <G.Input id="reason-owner" name="owner" label="Owner" />
        <G.Cluster gap="inline"><G.Button width="fill-narrow" onPress={noop}>Cancel</G.Button><Save width="fill-narrow" /></G.Cluster>
      </G.Form>
      <G.Fieldset legend="Bank" actions={<><Cancel /><Save /></>}>
        <G.Input id="reason-bank" name="bank" label="Bank" />
      </G.Fieldset>
    </G.Stack>
  ),
};
