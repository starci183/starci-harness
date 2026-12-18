import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { CardKeyboard } from '../core/composite/CardKeyboard/index.js';
import { LanguageGlyph, SettingsGlyph } from './fixtures.js';

/*
 * BUTTON & ICONBUTTON GROUND CONTEXT (A10-02, contributing.md Law 7):
 * Toast, Alert, CardKeyboard, TopBar, EntryFrame and SiteHeader provide GroundContext.
 * Button and IconButton read it, stamp their own `data-grammar-host-ground` / `data-grammar-in-key`
 * attribute, and own their host-ground look rules in Button/IconButton's own CSS section (0 cross-component overrides).
 */
const meta: Meta = { title: 'Leaves/Button GroundContext (A10-02)' };
export default meta;
type Story = StoryObj;

export const AlertHostGround: Story = {
  render: () => (
    <G.Stack gap="row">
      <G.Alert
        tone="informative"
        title="Workspace sync ready"
        description="Review the updated billing rules before publishing."
        action={{ label: 'Review changes', onAction: () => undefined }}
      />
      <G.Alert
        tone="affirmative"
        title="Deployment live"
        description="All health checks passed on production."
        action={{ label: 'Open release', onAction: () => undefined }}
      />
      <G.Alert
        tone="cautionary"
        title="API key expiring"
        description="Rotate the webhook secret within 7 days."
        action={{ label: 'Rotate key', onAction: () => undefined }}
      />
      <G.Alert
        tone="negative"
        title="Sync paused"
        description="The upstream token was revoked."
        action={{ label: 'Disconnect', isDestructive: true, onAction: () => undefined }}
      />
    </G.Stack>
  ),
};

export const CardKeyboardHostGround: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.SurfaceCard>
        <G.Stack gap="row">
          <G.Heading level={3}>Approval request</G.Heading>
          <G.Text tone="muted">Send revised quotation to customer?</G.Text>
        </G.Stack>
        <CardKeyboard
          kind="rows"
          label="Approval actions"
          rows={[
            [
              { id: 'approve', label: 'Approve', kind: 'primary', onPress: () => undefined },
              { id: 'reject', label: 'Reject', kind: 'danger', onPress: () => undefined },
            ],
            [{ id: 'later', label: 'Review later', kind: 'plain', onPress: () => undefined }],
          ]}
        />
      </G.SurfaceCard>
      <G.SurfaceCard>
        <G.Stack gap="row">
          <G.Heading level={3}>Pick a channel</G.Heading>
        </G.Stack>
        <CardKeyboard
          kind="list"
          label="Channel choices"
          keys={[
            { id: 'zalo', label: 'Zalo OA', meta: 'Connected', onPress: () => undefined },
            { id: 'email', label: 'Support email', meta: '2 pending', onPress: () => undefined },
          ]}
        />
      </G.SurfaceCard>
    </G.Stack>
  ),
};

export const HeaderBandIconButtons: Story = {
  render: () => (
    <G.TopBar
      brand={<G.Text role="label.item">NIVO Console</G.Text>}
      actions={
        <G.Cluster gap="inline">
          <G.IconButton variant="border" source={LanguageGlyph} label="Language" onPress={() => undefined} />
          <G.IconButton variant="border" source={SettingsGlyph} label="Settings" onPress={() => undefined} />
        </G.Cluster>
      }
    />
  ),
};
