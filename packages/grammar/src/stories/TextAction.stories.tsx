import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix, State, noop } from './fixtures.js';

const meta: Meta = {
  title: 'Self/TextAction',
};
export default meta;

type Story = StoryObj;

export const AppearancesAndStates: Story = {
  render: () => (
    <Matrix>
      <State label="Appearances">
        <G.TextAction appearance="inline" onPress={noop}>View audit log</G.TextAction>
        <G.TextAction appearance="muted" onPress={noop}>Clear filters</G.TextAction>
        <G.TextAction appearance="choice" isCurrent onPress={noop}>Selected choice</G.TextAction>
        <G.TextAction appearance="route" isCurrent onPress={noop}>Current route</G.TextAction>
        <G.TextAction appearance="section" onPress={noop}>Section action</G.TextAction>
        <G.TextAction appearance="destructive" onPress={noop}>Remove all</G.TextAction>
      </State>
      <State label="Disabled and pending">
        <G.TextAction isDisabled onPress={noop}>Unavailable action</G.TextAction>
        <G.TextAction isPending onPress={noop}>Refreshing</G.TextAction>
      </State>
    </Matrix>
  ),
};

export const Loading: Story = {
  render: () => (
    <Matrix>
      <State label="Loading">
        <G.TextAction isLoading>View audit log</G.TextAction>
        <G.TextAction appearance="muted" isLoading>Clear filters</G.TextAction>
      </State>
    </Matrix>
  ),
};
