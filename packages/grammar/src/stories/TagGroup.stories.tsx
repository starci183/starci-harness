import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix, State, noop } from './fixtures.js';

const ITEMS: ReadonlyArray<G.TagGroupItem> = [
  { id: 't1', label: 'Zalo OA' },
  { id: 't2', label: 'Messenger' },
  { id: 't3', label: 'Auto-approve', isOff: true, offLabel: 'paused' },
  { id: 't4', label: 'Read-only', isDisabled: true },
];

const meta: Meta = {
  title: 'Self/TagGroup',
};
export default meta;

type Story = StoryObj;

export const DefaultAndRemovable: Story = {
  render: () => (
    <Matrix maxWidth={560}>
      <State label="Read-only tags" direction="column">
        <G.TagGroup label="Connected channels" items={ITEMS} />
      </State>
      <State label="Removable filter tags with Clear all" direction="column">
        <G.TagGroup
          label="Active filters"
          items={ITEMS}
          onRemove={noop}
          removeLabel={(label) => `Remove ${label}`}
          onClearAll={noop}
          clearAllLabel="Clear all"
        />
      </State>
      <State label="Reorderable tags" direction="column">
        <G.TagGroup
          label="Priority order"
          items={ITEMS.slice(0, 3)}
          onReorder={noop}
          reorderInstructions="Hold Alt and press an arrow key to move a tag"
          reorderAnnouncement={(label, pos, total) => `${label} moved to position ${pos} of ${total}`}
        />
      </State>
    </Matrix>
  ),
};

export const Loading: Story = {
  render: () => (
    <Matrix maxWidth={560}>
      <State label="Loading" direction="column">
        <G.TagGroup label="Loading filters" items={ITEMS} isLoading />
      </State>
    </Matrix>
  ),
};
