import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/Kbd', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Stack gap="row">
    <G.Cluster gap="inline">
      <G.Text>Open command palette:</G.Text>
      <G.Kbd keys={['command', 'k']} />
    </G.Cluster>
    <G.Cluster gap="inline">
      <G.Text>Lưu thay đổi nhanh:</G.Text>
      <G.Kbd keys={['ctrl', 's']} />
    </G.Cluster>
    <G.Cluster gap="inline">
      <G.Text>Dismiss dialog:</G.Text>
      <G.Kbd keys={['escape']} />
    </G.Cluster>
  </G.Stack>
);

const HINTS: ReadonlyArray<readonly [string, string]> = [['enter', 'Approve'], ['E', 'Edit'], ['delete', 'Drop'], ['up', 'Previous']];

/** A key hint: the key leads a line of `Text`, and the words stand on the key's middle in every role; words that wrap keep the key on their first line. */
export const HintOnTheMiddle: Story = {
  render: () => (
    <G.Stack gap="row">
      {(['caption', 'body'] as const).map((role) => (
        <G.Cluster key={role} gap="row" wrap>
          {HINTS.map(([key, words]) => <G.Text key={key} role={role} tone="muted" startContent={<G.Kbd keys={[key]} />}>{words}</G.Text>)}
        </G.Cluster>
      ))}
      <div style={{ inlineSize: '12rem' }}><G.Text role="caption" startContent={<G.Kbd keys={['enter']} />}>Approve this suggestion and open the next one</G.Text></div>
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    const hints = [...canvasElement.querySelectorAll<HTMLElement>('.starci-core-text[data-start-content="true"]')];
    await expect(hints).toHaveLength(9);
    for (const hint of hints) {
      const key = hint.querySelector('.starci-core-kbd')?.getBoundingClientRect();
      const words = hint.querySelector('.starci-core-text-body');
      if (key === undefined || words === null) throw new Error('a hint without its key or its words');
      const firstLine = words.getBoundingClientRect().top + Number.parseFloat(getComputedStyle(words).lineHeight) / 2;
      await expect(Math.abs(firstLine - (key.top + key.height / 2))).toBeLessThanOrEqual(1);
    }
  },
};

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
