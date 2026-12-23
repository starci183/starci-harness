import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';

/**
 * PICTURES IN A TILE GRID. A tile holds words, so its track is never narrower than 9rem. A picture on its own has none: a `Grid kind="cards" size="tile"` whose cells
 * are all bare `Image`s stands three to a row in a narrow host (a side column, a drawer), and is the plain tile grid once the host holds three of 9rem.
 */
const meta: Meta = { title: 'Layout/Grid of pictures', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const HUES = ['#c2410c', '#0f766e', '#1d4ed8', '#7c3aed', '#be185d'];
const srcOf = (hue: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="${hue}"/></svg>`)}`;
const pictures = () => HUES.map((hue, index) => <G.Image key={hue} src={srcOf(hue)} alt={`Picture ${index + 1}`} ratio="1:1" fit="cover" />);

const Hosts = () => (
  <G.Stack gap="section">
    <div data-host="side" style={{ inlineSize: 276, maxInlineSize: '100%' }}><G.Grid kind="cards" columns={3} gap="inline" size="tile">{pictures()}</G.Grid></div>
    <div data-host="side-uncapped" style={{ inlineSize: 276, maxInlineSize: '100%' }}><G.Grid kind="cards" gap="inline" size="tile">{pictures()}</G.Grid></div>
    <div data-host="side-words" style={{ inlineSize: 276, maxInlineSize: '100%' }}>
      <G.Grid kind="cards" columns={3} gap="inline" size="tile">{['Tea', 'Oil'].map((name) => <G.SurfaceCard key={name} kind="tile" name={name} />)}</G.Grid>
    </div>
    <div data-host="page"><G.Grid kind="cards" gap="inline" size="tile">{pictures()}</G.Grid></div>
  </G.Stack>
);

const tracksOf = (root: HTMLElement, host: string): ReadonlyArray<number> => {
  const grid = root.querySelector(`[data-host="${host}"] [data-component="Grid"]`);
  return grid === null ? [] : getComputedStyle(grid).gridTemplateColumns.split(' ').map(Number.parseFloat);
};

/** 276 wide: three pictures a row, capped or not; tiles with words keep their 9rem floor, and a wide page keeps tracks of 9rem and more. */
export const ThreeInASideColumn: Story = {
  render: () => <Hosts />,
  play: async ({ canvasElement }) => {
    await expect(tracksOf(canvasElement, 'side')).toHaveLength(3);
    await expect(tracksOf(canvasElement, 'side-uncapped')).toHaveLength(3);
    await expect(tracksOf(canvasElement, 'side-words')).toHaveLength(1);
    const page = tracksOf(canvasElement, 'page');
    if (window.innerWidth < 480) await expect(page).toHaveLength(3);
    else await expect(Math.min(...page)).toBeGreaterThanOrEqual(144);
  },
};
