import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { StepCard, StepShape } from '../core/ext/graph/index.js';
import '../core/ext/graph/styles.css';

/**
 * Graph pills, `EdgeSlotContext`, and `Text tone="muted"` (A14-02):
 * - Top-edge run status (`InlineStatus`) and edit tag (`Badge`) read `EdgeSlotContext` and stamp `data-grammar-on-edge="true"`,
 *   owning their opaque surface mask and 1px tone border in their own CSS sections.
 * - Mode badges render core `Badge` (no hand-built chip CSS).
 * - Step descriptions pass `Text tone="muted"` directly (no `.starci-core-text` CSS recolouring).
 */
const meta: Meta = {
  title: 'Graph/Pills and text convergence',
  parameters: { layout: 'padded', grammar: { catalog: true } },
};
export default meta;
type Story = StoryObj;

const MODE_LABELS = { ask: 'Ask first', studio: 'Studio', manual: 'Manual' } as const;
const TAG_LABELS = { problem: 'Problem', changed: 'Changed', new: 'New' } as const;

/** Run-status card, edit-tag card, and decision diamond verifying `data-grammar-on-edge`, core `Badge` mode chips, and `Text tone="muted"`. */
export const OnEdgeAndMutedText: Story = {
  render: () => (
    <G.Cluster gap="section" align="start">
      <div className="starci-step-frame" data-tone="info" data-state="running" style={{ inlineSize: 196 }}>
        <StepCard
          kind="ai"
          kindLabel="AI"
          title="Score incoming lead"
          subtitle="Matches industry and budget against ICP rules."
          status={{ state: 'running', label: 'Running' }}
          mode="ask"
          modeLabels={MODE_LABELS}
        />
      </div>
      <div className="starci-step-frame" style={{ inlineSize: 196 }}>
        <StepCard
          kind="action"
          kindLabel="Action"
          title="Create invoice"
          subtitle="Sends VietQR payment link to customer."
          tags={['changed']}
          tagLabels={TAG_LABELS}
          mode="studio"
          modeLabels={MODE_LABELS}
        />
      </div>
      <StepShape
        shape="if"
        title="Over limit?"
        subtitle="Orders above 500,000 VND require approval."
        status={{ state: 'notRun', label: 'Not run' }}
      />
    </G.Cluster>
  ),
  play: async ({ canvasElement }) => {
    const runningStatus = canvasElement.querySelector('.starci-step-state [data-component="InlineStatus"][data-grammar-on-edge="true"]');
    expect(runningStatus).not.toBeNull();

    const editTagBadge = canvasElement.querySelector('.starci-step-state.starci-step-tag [data-component="Badge"][data-grammar-on-edge="true"]');
    expect(editTagBadge).not.toBeNull();

    const modeBadges = canvasElement.querySelectorAll('.starci-step-card-mode [data-component="Badge"]');
    expect(modeBadges.length).toBe(2);

    const mutedCardLine = canvasElement.querySelector('.starci-step-card-line [data-component="Text"][data-tone="muted"]');
    expect(mutedCardLine).not.toBeNull();

    const mutedShapeDesc = canvasElement.querySelector('.starci-step-shape-description [data-component="Text"][data-tone="muted"]');
    expect(mutedShapeDesc).not.toBeNull();
  },
};
