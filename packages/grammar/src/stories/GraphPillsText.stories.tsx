import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { StepCard, StepShape } from '../core/ext/graph/index.js';
import '../core/ext/graph/styles.css';

/**
 * Graph pills, `EdgeSlotContext`, and `Text tone="muted"` (A14-02):
 * - The run's state on the top edge is the state's glyph and words (`InlineStatus`) on the step's own chip; the edit tag (`Badge`) reads `EdgeSlotContext` and
 *   stamps `data-grammar-on-edge="true"`, owning its opaque surface mask and 1px line in its own CSS section.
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

/** Run-status card, edit-tag card, and decision diamond with the state chip, core `Badge` mode chips, and `Text tone="muted"`. */
export const OnEdgeAndMutedText: Story = {
  render: () => (
    <G.Cluster gap="section" align="start">
      <div className="starci-step-frame" data-tone="info" data-state="running" style={{ inlineSize: 300 }}>
        <StepCard
          kind="ai"
          width={300}
          title="Score incoming lead"
          subtitle="Matches the budget."
          status={{ state: 'running', label: 'Running' }}
          mode="ask"
          modeLabels={MODE_LABELS}
        />
      </div>
      <div className="starci-step-frame" style={{ inlineSize: 300 }}>
        <StepCard
          kind="action"
          width={300}
          title="Create invoice"
          subtitle="Sends the payment link."
          tags={['changed']}
          tagLabels={TAG_LABELS}
          mode="studio"
          modeLabels={MODE_LABELS}
        />
      </div>
      <StepShape
        shape="if"
        title="Over limit?"
        subtitle="Large orders wait."
        status={{ state: 'notRun', label: 'Not run' }}
      />
    </G.Cluster>
  ),
  play: async ({ canvasElement }) => {
    const runningStatus = canvasElement.querySelector('.starci-step-state[data-tone="info"] [data-component="InlineStatus"]');
    expect(runningStatus).not.toBeNull();

    const editTagBadge = canvasElement.querySelector('.starci-step-state.starci-step-tag [data-component="Badge"][data-grammar-on-edge="true"]');
    expect(editTagBadge).not.toBeNull();

    const modeBadges = canvasElement.querySelectorAll('.starci-step-card-mode [data-component="Badge"]');
    expect(modeBadges.length).toBe(2);

    const mutedCardLine = canvasElement.querySelector('.starci-step-card .starci-step-row-line [data-component="Text"][data-tone="muted"]');
    expect(mutedCardLine).not.toBeNull();

    const mutedShapeDesc = canvasElement.querySelector('.starci-step-shape .starci-step-row-line [data-component="Text"][data-tone="muted"]');
    expect(mutedShapeDesc).not.toBeNull();
  },
};
