import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

/**
 * A list by the ground it stands on: in Core a list the reader can press stands on the grey page in a white card; one that is only read, and any
 * list inside a card, pane or overlay, is flat.
 */
const meta: Meta = { title: 'Surfaces/Surface elevation' };
export default meta;
type Story = StoryObj;

const ROWS = [
  { id: 'a', title: 'Email', description: 'Receives customer messages' },
  { id: 'b', title: 'Chat', description: 'Receives customer messages' },
];

export const WellAndAside: Story = {
  render: () => (
    <div style={{ height: 360 }}>
      <G.PaneGrid label="Elevation" areas={['well aside']} columns={['fill', 'standard']}>
        <G.Pane area="well" label="Well">
          <G.PaneSection>
            <G.Section kind="list" title="On pink" items={ROWS} empty={<G.EmptyNotice message="Empty" />} />
          </G.PaneSection>
        </G.Pane>
        <G.Pane area="aside" content="full" label="Aside">
          <G.PaneSection>
            <G.Section kind="list" title="On white" items={ROWS} empty={<G.EmptyNotice message="Empty" />} />
          </G.PaneSection>
        </G.Pane>
      </G.PaneGrid>
    </div>
  ),
};
