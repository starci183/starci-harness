import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const SAMPLE_QR_DATA_URI =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#fff"/><rect x="12" y="12" width="32" height="32" fill="#111"/><rect x="76" y="12" width="32" height="32" fill="#111"/><rect x="12" y="76" width="32" height="32" fill="#111"/><rect x="52" y="52" width="16" height="16" fill="#111"/></svg>',
  );

/**
 * Small fact props batch (A19-24): Form `isDisabled` & `layout="inline"`, MediaFrame `measure`,
 * Image inline `data:` URI source, and WorkspaceShell `fullscreenLayer`.
 */
const meta: Meta = {
  title: 'Common/Small Fact Props (A19-24)',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

/** Form `isDisabled` wraps controls in a disabled fieldset and blocks submit; `layout="inline"` aligns one row. */
export const FormDisabledAndInline: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.SurfaceCard label="Closed intake form (isDisabled)">
        <G.Form label="Closed support request" isDisabled>
          <G.Input id="closed-support-subject" name="subject" label="Subject" placeholder="Billing question for workspace" />
          <G.Button variant="primary" type="submit">Send request</G.Button>
        </G.Form>
      </G.SurfaceCard>
      <G.SurfaceCard label="Waitlist notify row (layout=inline)">
        <G.Form label="Pilot notification" layout="inline">
          <G.Input id="pilot-notify-email" name="email" kind="email" label="Work email" placeholder="operations@nivo.vn" />
          <G.Button variant="primary" type="submit">Notify me</G.Button>
        </G.Form>
      </G.SurfaceCard>
    </G.Stack>
  ),
};

/** MediaFrame `measure` caps a spot picture (`compact`) or editorial figure (`reading`) to the Grammar measure ramp. */
export const MediaFrameMeasures: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.MediaFrame
        measure="compact"
        aspect="square"
        media={<G.Image src={SAMPLE_QR_DATA_URI} alt="Workspace setup QR code" width={192} height={192} ratio="1:1" fit="contain" />}
        caption="Compact measure with inline data-URI QR image (paints immediately without shimmer)."
      />
      <G.MediaFrame
        measure="reading"
        aspect="landscape"
        media={<G.Image src={SAMPLE_QR_DATA_URI} alt="Reading column diagram" width={640} height={400} ratio="16:9" fit="contain" />}
        caption="Reading measure capped to --starci-core-reading-measure."
      />
    </G.Stack>
  ),
};

/** WorkspaceShell `fullscreenLayer` renders an app's fullscreen dock or canvas over the shell at the overlay layer. */
export const WorkspaceShellFullscreenLayer: Story = {
  render: () => (
    <G.WorkspaceShell
      primaryLabel="Operations workspace"
      primary={
        <G.Stack gap="row">
          <G.Heading level={1}>Operations Queue</G.Heading>
          <G.Text>Underlying workspace content stays mounted beneath the fullscreen dock layer.</G.Text>
        </G.Stack>
      }
      fullscreenLayer={
        <G.SurfaceCard label="Fullscreen Dock">
          <G.Text>Expanded dock panel rendered through WorkspaceShell fullscreenLayer.</G.Text>
        </G.SurfaceCard>
      }
    />
  ),
};
