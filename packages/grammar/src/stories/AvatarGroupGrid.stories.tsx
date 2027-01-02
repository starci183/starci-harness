import type { Meta, StoryObj } from '@storybook/react-vite';
import React from 'react';
import * as G from '../common/index.js';
import { Matrix, State, placeholderImage } from './fixtures.js';

const meta: Meta = { title: 'Navigation & Data/Group Identity' };
export default meta;

type Story = StoryObj;

const members: ReadonlyArray<G.AvatarGroupItem> = [
  { id: 'alex', name: 'Alex Morgan', src: placeholderImage('A', 40) },
  { id: 'sam', name: 'Sam Lee', src: placeholderImage('S', 160) },
  { id: 'robin', name: 'Robin Park', seed: 'user-robin', kind: 'agent' },
  { id: 'jordan', name: 'Jordan Kim', seed: 'user-jordan', src: placeholderImage('J', 290) },
  { id: 'taylor', name: 'Taylor Fox' },
  { id: 'casey', name: 'Casey Wu' },
];

const overflowLabel = (count: number) => `${count} more members`;
const thirtyMembers: ReadonlyArray<G.AvatarGroupItem> = [
  ...members,
  ...Array.from({ length: 24 }, (_, index) => ({ id: `member-${index}`, name: `Member ${index + 7}` })),
];

/** One group identity (a 2 by 2 cluster of small round members) stays the size of its adjacent person avatar at every supported size. */
export const Grid: Story = {
  render: () => (
    <Matrix>
      <State label="The cluster: one, two (diagonal), three (two over one), four and the headcount 5, 6 and 30 in the last cell">
        {[1, 2, 3, 4, 5, 6, 30].map((count) => <G.AvatarGroup key={count} label={`Conversation with ${count} members`} layout="grid" items={thirtyMembers.slice(0, count)} overflowLabel={overflowLabel} />)}
      </State>
      <State label="Same sizes as Avatar: sm 24 and md 40">
        {(['sm', 'md'] as const).map((size) => (
          <React.Fragment key={size}>
            <G.Avatar name="Alex Morgan" src={placeholderImage('A', 40)} size={size} />
            <G.AvatarGroup label={`Study group (${size})`} layout="grid" size={size} items={members} overflowLabel={overflowLabel} />
          </React.Fragment>
        ))}
      </State>
      <State label="Initials and failed-image fallback use Avatar's same parts">
        <G.AvatarGroup label="Study partners" layout="grid" items={[{ id: 'alex', name: 'Alex Morgan' }, { id: 'sam', name: 'Sam Lee', src: 'data:image/png;base64,broken' }, { id: 'robin', name: 'Robin Park', fallback: 'RP' }]} overflowLabel={overflowLabel} />
      </State>
      <State label="Seeded initials, uploaded src wins, and free-text agents in both layouts">
        {(['row', 'grid'] as const).map((layout) => <G.AvatarGroup key={layout} label={`Identity sources (${layout})`} layout={layout} items={[
          { id: 'alex', name: 'Alex Morgan', seed: 'user-alex' },
          { id: 'sam', name: 'Sam Lee', seed: 'user-sam', src: placeholderImage('S', 160) },
          { id: 'robin', name: 'Th\u1ea3o V\u00e2n Mkt', kind: 'agent' },
        ]} overflowLabel={overflowLabel} />)}
      </State>
      <State label="Empty member data uses the named group's initials">
        <G.AvatarGroup label="Study group" layout="grid" items={[]} overflowLabel={overflowLabel} />
      </State>
      <State label="Three faces sent, 47 people in all: the count and the last line of the list come from total">
        <G.AvatarGroup label="Everyone" items={members.slice(0, 3)} total={47} overflowLabel={overflowLabel} />
        <G.AvatarGroup label="Everyone" size="sm" items={members.slice(0, 3)} total={47} overflowLabel={overflowLabel} />
        <G.AvatarGroup label="Everyone" layout="grid" items={members.slice(0, 3)} total={47} overflowLabel={overflowLabel} />
        <G.AvatarGroup label="Everyone" layout="grid" items={members.slice(0, 2)} total={3} overflowLabel={overflowLabel} />
        <G.AvatarGroup label="Everyone" items={members.slice(0, 3)} total={2} overflowLabel={overflowLabel} />
      </State>
      <State label="The member row still stacks and takes the md size">
        <G.AvatarGroup label="Study group members" size="md" items={members} max={4} overflowLabel={overflowLabel} />
      </State>
    </Matrix>
  ),
};


/** Loading region parity: AvatarGroup keeps its ready cluster and row geometry under shimmers. */
export const Loading: Story = {
  render: () => (
    <G.SurfaceCard isLoading>
      <G.Cluster gap="row">
        <G.AvatarGroup label="Loading group cluster" layout="grid" items={members} overflowLabel={overflowLabel} />
        <G.AvatarGroup label="Loading member row" size="md" items={members} max={4} overflowLabel={overflowLabel} />
      </G.Cluster>
    </G.SurfaceCard>
  ),
};
