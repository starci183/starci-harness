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

/** Words that take several lines start at the start edge, never centred, with the arrow kept beside them. */
export const SeveralLines: Story = {
  render: () => (
    <div style={{ width: '14rem' }}>
      <G.TextAction onPress={noop} endContent={<span aria-hidden="true">→</span>}>A short video about the December offer for returning guests</G.TextAction>
    </div>
  ),
};

/** A command of several lines in a sentence pushes what follows it down, as plain words do. */
export const TwoLinesInASentence: Story = {
  globals: { grammarFamily: 'core', grammarTheme: 'light' },
  render: () => (
    <div style={{ inlineSize: '12rem' }}>
      <G.Timeline label="Các bước" items={[
        { id: 'a', title: <G.TextAction onPress={() => undefined}>Gửi báo giá cho chị Thu Trang và chờ trả lời</G.TextAction>, description: '09:41' },
        { id: 'b', title: <G.TextAction onPress={() => undefined}>Duyệt</G.TextAction>, description: '09:45' },
      ]} />
      <G.DescriptionList items={[
        { id: 'c', term: 'Nguồn', description: <G.TextAction onPress={() => undefined}>Khách hỏi trên trang Facebook của tiệm hôm qua</G.TextAction> },
        { id: 'd', term: 'Người giữ', description: 'Hà Phạm' },
      ]} />
    </div>
  ),
};
