import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

/**
 * A Button with an icon takes HeroUI v3's padding (0.37.5): padding-inline px-4 on both sides, an 8px gap, the vendor's -2px inline margin.
 * Its icon follows the Button's height (the icon size table, owner 2026-11-23): 16 beside a label, 20 alone in a 40 button, at every width. The deprecated `sm`
 * draws as `md` and is shown here only to prove it.
 */
const meta: Meta = { title: 'Controls/Button icon sizes' };
export default meta;
type Story = StoryObj;

export const Sizes: Story = {
  parameters: { grammar: { catalog: true } },
  render: () => (
    <G.Stack gap="section">
      <G.Cluster gap="row">
        <G.Button variant="primary" size="md" startGlyph="plus">Add</G.Button>
        <G.Button variant="primary" size="lg" startGlyph="plus">Add</G.Button>
        <G.Button variant="primary" size="md">Add</G.Button>
        <G.Button variant="border" size="md" endArrow>Open</G.Button>
        <G.Button variant="border" endArrow>Open</G.Button>
      </G.Cluster>
    </G.Stack>
  ),
};
