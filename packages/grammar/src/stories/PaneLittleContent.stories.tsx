import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Frames/Pane little content', parameters: { layout: 'fullscreen', grammar: { bleed: true } } };
export default meta;
type Story = StoryObj;

const noop = (): void => undefined;

/** A few settings: the white pane keeps its full size, the column of 560 stands in its middle. */
export const FewRows: Story = {
  render: () => (
    <div style={{ blockSize: '100vh' }}>
      <G.PaneGrid label="Settings" areas={['main']}>
        <G.Pane area="main" content="narrow">
          <G.PaneSection><G.PaneHeader title="General" description="Name and time zone" /></G.PaneSection>
          <G.PaneSection>
            <G.Section
              kind="list"
              layout="settings"
              title="Workspace"
              empty={null}
              items={[
                { id: 'name', title: 'Name', description: 'Northstar', action: { label: 'Change', press: noop } },
                { id: 'zone', title: 'Time zone', description: 'GMT+7', action: { label: 'Change', press: noop } },
              ]}
            />
          </G.PaneSection>
        </G.Pane>
      </G.PaneGrid>
    </div>
  ),
};

/** Nothing yet: one sentence and its action in the middle of the pane both ways. */
export const NothingYet: Story = {
  render: () => (
    <div style={{ blockSize: '100vh' }}>
      <G.PaneGrid label="People" areas={['main']}>
        <G.Pane area="main" content="narrow">
          <G.PaneSection>
            <G.EmptyNotice message="No people yet" description="Whoever writes to you gets a record here." actionLabel="Add a person" onAction={noop} />
          </G.PaneSection>
        </G.Pane>
      </G.PaneGrid>
    </div>
  ),
};
