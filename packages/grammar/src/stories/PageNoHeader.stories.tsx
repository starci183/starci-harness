import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';

/** A page with no `header`: only a `standard` page keeps a region step above its body; `bleed` and `panes` fill their region from its top edge. */
const meta: Meta = { title: 'Pages/No header', parameters: { layout: 'fullscreen' } };
export default meta;
type Story = StoryObj;

const Body = () => <G.Text>Nội dung bắt đầu ở đây</G.Text>;
const pageOf = (root: HTMLElement): HTMLElement => root.querySelector<HTMLElement>('[data-component="Page"]')!;
/** How far the body's box stands below the page's own top edge. */
const topGap = (root: HTMLElement): number => {
  const page = pageOf(root);
  return page.querySelector('.starci-core-page-body')!.getBoundingClientRect().top - page.getBoundingClientRect().top;
};

export const Standard: Story = {
  render: () => <G.Page><Body /></G.Page>,
  play: async ({ canvasElement }) => {
    await expect(topGap(canvasElement)).toBeGreaterThan(0);
  },
};

export const Bleed: Story = {
  render: () => <G.Page chrome="bleed"><Body /></G.Page>,
  play: async ({ canvasElement }) => {
    await expect(topGap(canvasElement)).toBe(0);
  },
};

export const Panes: Story = {
  render: () => (
    <G.Page chrome="panes">
      <G.PaneGrid label="Hộp thư" areas={['main']}>
        <G.Pane area="main" label="Hội thoại"><Body /></G.Pane>
      </G.PaneGrid>
    </G.Page>
  ),
  play: async ({ canvasElement }) => {
    await expect(topGap(canvasElement)).toBe(0);
  },
};
