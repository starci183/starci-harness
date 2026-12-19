import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix, State, noop } from './fixtures.js';

const ITEMS: ReadonlyArray<G.ListBoxItem> = [
  {
    id: 'room-1',
    label: 'Sales Operations',
    isAgent: true,
    description: '3 quotes waiting for pricing confirmation before 17:00',
    emphasis: 'unread',
    leading: <G.Avatar name="Sales Operations" size="md" tone="accent" />,
    meta: '2m',
    footer: <G.Badge tone="warning">Needs approval</G.Badge>,
  },
  {
    id: 'room-2',
    label: 'Customer Care',
    description: 'All morning inquiries answered on Zalo and Messenger',
    leading: <G.Avatar name="Customer Care" size="md" />,
    meta: '18m',
    footer: <G.Badge tone="success" isDot>Online</G.Badge>,
  },
  {
    id: 'room-3',
    label: 'Archived channel',
    description: 'Read-only history from last quarter',
    leading: <G.Avatar name="Archived channel" size="md" />,
    isDisabled: true,
  },
];

const meta: Meta = {
  title: 'Self/ListBox',
};
export default meta;

type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <Matrix maxWidth={480}>
      <State label="Single selection" direction="column">
        <G.ListBox
          label="Workspace channels"
          items={ITEMS}
          selectionMode="single"
          defaultSelectedIds={['room-1']}
          onSelectionChange={noop}
        />
      </State>
      <State label="Navigation links (selectionMode=none)" direction="column">
        <G.ListBox
          label="Quick links"
          items={[
            { id: 'l1', label: 'Order queue', description: '12 open orders', href: '#orders' },
            { id: 'l2', label: 'Team approvals', description: '2 pending decisions', href: '#approvals' },
          ]}
        />
      </State>
    </Matrix>
  ),
};

export const LoadingAndStates: Story = {
  render: () => (
    <Matrix maxWidth={480}>
      <State label="Loading" direction="column">
        <G.ListBox label="Loading channels" items={ITEMS} isLoading />
      </State>
      <State label="Empty" direction="column">
        <G.ListBox label="Empty channels" items={[]} emptyContent={<G.EmptyNotice message="No channels found" />} />
      </State>
      <State label="Error" direction="column">
        <G.ListBox
          label="Failed channels"
          items={[]}
          error={{ message: 'Could not load channels', actionLabel: 'Retry', onAction: noop }}
        />
      </State>
    </Matrix>
  ),
};
