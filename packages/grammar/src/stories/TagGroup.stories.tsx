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

/** (4) The dashed trailing add control inside TagGroup (`onAdd` + `addLabel`), after items or alone; disabled and pending. */
export const TagGroupAdd: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.TagGroup
        label="Cách bắt đầu"
        size="sm"
        items={[{ id: 'manual', label: 'Bấm chạy' }, { id: 'cron', label: 'Mỗi sáng 8:00' }]}
        onAdd={noop}
        addLabel="Thêm cách bắt đầu"
      />
      <G.Cluster gap="inline" align="center">
        <G.TagGroup label="Trigger tự động" items={[]} onAdd={noop} addLabel="Thêm trigger tự động" />
        <G.TagGroup label="Cách bắt đầu (khoá)" items={[]} onAdd={noop} addLabel="Thêm cách bắt đầu" isAddDisabled />
        <G.TagGroup label="Cách bắt đầu (đang tải)" items={[]} onAdd={noop} addLabel="Thêm cách bắt đầu" isAddPending />
      </G.Cluster>
    </G.Stack>
  ),
};

TagGroupAdd.parameters = { ...{ layout: 'padded' }, ...TagGroupAdd.parameters };
