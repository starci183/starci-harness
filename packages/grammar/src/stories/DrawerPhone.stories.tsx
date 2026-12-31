import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

/** A side Drawer is FULL width under 768 (0.37.8): at a phone width no strip of the page stays visible beside it. */
const meta: Meta = { title: 'Overlays/Drawer on a phone' };
export default meta;
type Story = StoryObj;

export const FullWidthOnPhone: Story = {
  globals: { viewport: { value: 'mobile1', isRotated: false } },
  render: () => (
    <G.Drawer title="Parameters" closeLabel="Close" placement="right" isOpen onOpenChange={() => undefined} trigger={<G.Button>Open</G.Button>}>
      <G.Text>Drawer content.</G.Text>
    </G.Drawer>
  ),
};


/** Loading state: Drawer keeps its shell and renders its body in loading geometry. */
export const Loading: Story = {
  render: () => (
    <G.Drawer title="Parameters" closeLabel="Close" placement="right" isOpen isLoading onOpenChange={() => undefined} trigger={<G.Button>Open</G.Button>}>
      <G.Text>Loading drawer parameters.</G.Text>
    </G.Drawer>
  ),
};

/** The head's own control stands on the title's line, before the close and as tall as it, on a phone too. */
export const HeadTools: Story = {
  render: () => (
    <G.Drawer title="December price list" closeLabel="Close" placement="right" isOpen onOpenChange={() => undefined} tools={<G.IconButton variant="border" glyph="more" label="More" onPress={() => undefined} />}>
      <G.Text>Drawer content.</G.Text>
    </G.Drawer>
  ),
};
