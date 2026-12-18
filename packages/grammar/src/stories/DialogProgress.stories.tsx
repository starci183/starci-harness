import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';

/**
 * `Dialog presentation="inline"` with `progress={0..1}` (A19-12A):
 * Scrubbed entrance for demo frames and reels. Grammar owns the inline backdrop dimming, dialog opacity,
 * and rise/scale entrance transform through `--_dialog-progress` (clamped to `[0, 1]`), across both
 * Core and Offset Pop families in light and dark modes.
 */
const meta: Meta = {
  title: 'Overlays/Dialog inline progress',
  parameters: { layout: 'padded', grammar: { catalog: true } },
};
export default meta;
type Story = StoryObj;

const noop = (): void => undefined;

const Frame = ({ label, progress }: { readonly label: string; readonly progress: number }) => (
  <G.Stack gap="inline">
    <G.Text role="label.item">{label}</G.Text>
    <div
      data-progress-frame={label}
      style={{
        position: 'relative',
        minBlockSize: '26rem',
        overflow: 'hidden',
        border: '1px solid var(--border)',
        borderRadius: 'var(--grammar-radius-surface)',
        background: 'var(--background)',
        padding: 'var(--grammar-inset)',
      }}
    >
      <G.Stack gap="row">
        <G.Heading level={3}>Workspaces</G.Heading>
        <G.Text tone="muted">Select an existing workspace or create a new one for your store.</G.Text>
      </G.Stack>
      <G.Dialog
        presentation="inline"
        size="md"
        progress={progress}
        title="Create workspace"
        description="Name your store and pick the default time zone."
        closeLabel="Close dialog"
        footer={
          <G.Cluster gap="inline">
            <G.Button variant="border" onPress={noop}>Cancel</G.Button>
            <G.Button variant="primary" onPress={noop}>Create workspace</G.Button>
          </G.Cluster>
        }
      >
        <G.Stack gap="row">
          <G.Input
            id={`workspace-name-${label}`}
            name="name"
            label="Workspace name"
            description="Shown in the workspace switcher and invoices."
            isRequired
            value="Minh Coffee Roasters"
            onValueChange={noop}
          />
        </G.Stack>
      </G.Dialog>
    </div>
  </G.Stack>
);

/** 0%, 50%, and 100% scrubbed inline dialog states side by side, plus out-of-range clamping checks. */
export const ScrubbedStages: Story = {
  render: () => (
    <G.Stack gap="section">
      <Frame label="0%" progress={0} />
      <Frame label="50%" progress={0.5} />
      <Frame label="100%" progress={1} />
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    const cases: readonly { readonly label: string; readonly expected: string; readonly expectIdentity: boolean }[] = [
      { label: '0%', expected: '0', expectIdentity: false },
      { label: '50%', expected: '0.5', expectIdentity: false },
      { label: '100%', expected: '1', expectIdentity: true },
    ];
    for (const item of cases) {
      const frame = canvasElement.querySelector(`[data-progress-frame="${item.label}"]`);
      expect(frame).not.toBeNull();
      if (frame === null) continue;
      const stage = frame.querySelector('.starci-core-dialog-inline-stage');
      const backdrop = frame.querySelector('.starci-core-dialog-inline-backdrop');
      const dialog = frame.querySelector('.starci-core-dialog');
      expect(stage).not.toBeNull();
      expect(backdrop).not.toBeNull();
      expect(dialog).not.toBeNull();
      if (stage === null || backdrop === null || dialog === null) continue;
      expect(stage.getAttribute('data-grammar-dialog-progress')).toBe(item.expected);
      expect(getComputedStyle(backdrop).opacity).toBe(item.expected);
      expect(getComputedStyle(dialog).opacity).toBe(item.expected);
      const transform = getComputedStyle(dialog).transform;
      if (item.expectIdentity) {
        expect(transform === 'none' || transform === 'matrix(1, 0, 0, 1, 0, 0)').toBe(true);
      } else {
        expect(transform).not.toBe('none');
      }
    }
  },
};

/** Out-of-range values clamp cleanly into `[0, 1]`. */
export const ClampedBounds: Story = {
  render: () => (
    <G.Stack gap="section">
      <Frame label="below-zero" progress={-0.5} />
      <Frame label="above-one" progress={1.8} />
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    const low = canvasElement.querySelector('[data-progress-frame="below-zero"] .starci-core-dialog-inline-stage');
    const high = canvasElement.querySelector('[data-progress-frame="above-one"] .starci-core-dialog-inline-stage');
    expect(low?.getAttribute('data-grammar-dialog-progress')).toBe('0');
    expect(high?.getAttribute('data-grammar-dialog-progress')).toBe('1');
  },
};
