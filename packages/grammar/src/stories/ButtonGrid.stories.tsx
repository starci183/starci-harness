import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent } from 'storybook/test';
import * as G from '../common/index.js';
import { HeroArrowDown, HeroArrowUp, HeroMinus, HeroPlus } from '../core/leaf/Icon/heroicons.js';
import { noop } from './fixtures.js';

/**
 * BUTTONS JOINED INTO ONE BLOCK. One frame, round at its outer corners only; square cells of the control height that touch, one line between them both
 * ways. Every cell is a command, or one cell of them is the chosen one.
 */
const meta: Meta = { title: 'Controls/Button grid', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const ZOOM: ReadonlyArray<G.ButtonGridCommand> = [
  { id: 'in', label: 'Phóng to', isIconOnly: true, source: HeroPlus, onPress: noop },
  { id: 'out', label: 'Thu nhỏ', isIconOnly: true, source: HeroMinus, onPress: noop },
];
const FLOORS: ReadonlyArray<G.ButtonGridCommand> = [
  { id: 'up', label: 'Lên sân thượng', detail: '3', endSource: HeroArrowUp, onPress: noop },
  { id: 'down', label: 'Xuống sảnh', detail: '1', endSource: HeroArrowDown, onPress: noop },
];
const VIEWS: ReadonlyArray<G.ButtonGridChoice> = [
  { id: 'all', label: 'Cả phòng' },
  { id: 'lift', label: 'Thang máy' },
  { id: 'window', label: 'Cửa sổ' },
  { id: 'table', label: 'Bàn họp' },
  { id: 'shelf', label: 'Kệ sách' },
  { id: 'balcony', label: 'Ban công' },
];
const LONG: ReadonlyArray<G.ButtonGridChoice> = [
  { id: 'all', label: 'Nhìn cả phòng từ trên cao' },
  { id: 'lift', label: 'Lối thang máy phía đông' },
  { id: 'window', label: 'Cửa sổ' },
];

const Choice = ({ label, columns, items, initial }: { readonly label: string; readonly columns: number; readonly items: ReadonlyArray<G.ButtonGridChoice>; readonly initial: string | null }) => {
  const [selectedId, setSelectedId] = useState(initial);
  return <G.ButtonGrid label={label} columns={columns} items={items} selectedId={selectedId} onSelect={setSelectedId} />;
};

/** Two rows of one glyph: each cell a square of the control size, its name for assistive technology only. */
export const TwoGlyphs: Story = {
  render: () => <G.ButtonGrid label="Thu phóng" columns={1} items={ZOOM} />,
  play: async ({ canvasElement }) => {
    const cells = [...canvasElement.querySelectorAll<HTMLElement>('[data-grammar-button-grid-cell]')];
    for (const cell of cells) await expect(cell.offsetWidth).toBe(cell.offsetHeight);
    await expect(cells.map((cell) => cell.getAttribute('aria-label'))).toEqual(['Phóng to', 'Thu nhỏ']);
    await expect(cells.some((cell) => cell.hasAttribute('aria-pressed'))).toBe(false);
  },
};

/** One row of three, one of them chosen: a cell is as wide as its words, and a press moves the grey ground. */
export const OneChosen: Story = {
  render: () => <Choice label="Góc nhìn" columns={3} items={VIEWS.slice(0, 3)} initial="all" />,
  play: async ({ canvasElement }) => {
    const pressed = () => [...canvasElement.querySelectorAll('[data-grammar-button-grid-cell]')].map((cell) => cell.getAttribute('aria-pressed'));
    await expect(pressed()).toEqual(['true', 'false', 'false']);
    await userEvent.click(canvasElement.querySelectorAll('[data-grammar-button-grid-cell]')[2] as HTMLElement);
    await expect(pressed()).toEqual(['false', 'false', 'true']);
  },
};

/** The label at the start, a short fact and a glyph at the end: the facts and the glyphs of the two rows stand under each other. */
export const DetailAndGlyph: Story = {
  render: () => <G.ButtonGrid label="Đổi tầng" columns={1} items={FLOORS} />,
};

/** Two rows of three, nothing chosen yet: the columns line up, each as wide as its longest words. */
export const TwoRowsOfThree: Story = {
  render: () => <Choice label="Góc nhìn" columns={3} items={VIEWS} initial={null} />,
};

/** Five items in three columns: the last cell fills the rest of its row and carries the corner. */
export const ShortLastRow: Story = {
  render: () => <Choice label="Góc nhìn" columns={3} items={VIEWS.slice(0, 5)} initial="shelf" />,
};

/** A cell that cannot be pressed now: its words are faint, its ground and the lines round it are not. */
export const OneDisabled: Story = {
  render: () => (
    <G.Cluster gap="row">
      <G.ButtonGrid label="Thu phóng" columns={2} items={ZOOM.map((item) => ({ ...item, isDisabled: item.id === 'out' }))} />
      <Choice label="Góc nhìn" columns={3} items={VIEWS.slice(0, 3).map((item) => ({ ...item, isDisabled: item.id === 'lift' }))} initial="all" />
    </G.Cluster>
  ),
};

/** From right to left the first cell stands at the right, with the right corners. */
export const RightToLeft: Story = {
  render: () => (
    <div dir="rtl">
      <G.Cluster gap="row">
        <Choice label="Góc nhìn" columns={3} items={VIEWS.slice(0, 5)} initial="all" />
        <G.ButtonGrid label="Đổi tầng" columns={1} items={FLOORS} />
      </G.Cluster>
    </div>
  ),
};

/** The width of a phone: the block never leaves its place, and a label with no room takes a second line. */
export const PhoneWidth: Story = {
  render: () => (
    <div style={{ maxWidth: '20rem' }}>
      <G.Stack gap="row">
        <Choice label="Góc nhìn" columns={3} items={VIEWS} initial="all" />
        <Choice label="Góc nhìn có tên dài" columns={3} items={LONG} initial="lift" />
        <G.ButtonGrid label="Đổi tầng" columns={1} items={FLOORS} />
      </G.Stack>
    </div>
  ),
  play: async ({ canvasElement }) => {
    for (const grid of canvasElement.querySelectorAll<HTMLElement>('[data-component="ButtonGrid"]')) {
      await expect(grid.getBoundingClientRect().width).toBeLessThanOrEqual(320);
      await expect(grid.scrollWidth).toBeLessThanOrEqual(grid.clientWidth);
    }
  },
};

/** Every form side by side on a ground that is not white, as it stands over a picture or a canvas. */
export const Together: Story = {
  parameters: { grammar: { catalog: true } },
  render: () => (
    <div style={{ padding: '1rem', background: 'var(--surface-secondary)' }}>
      <G.Cluster gap="row">
        <G.ButtonGrid label="Thu phóng, một cột" columns={1} items={ZOOM} />
        <G.ButtonGrid label="Thu phóng, một hàng" columns={2} items={ZOOM} />
        <Choice label="Góc nhìn, một hàng" columns={3} items={VIEWS.slice(0, 3)} initial="all" />
        <Choice label="Góc nhìn, hai hàng" columns={3} items={VIEWS} initial="all" />
        <Choice label="Góc nhìn, hàng cuối ngắn" columns={3} items={VIEWS.slice(0, 5)} initial="shelf" />
        <G.ButtonGrid label="Đổi tầng" columns={1} items={FLOORS} />
      </G.Cluster>
    </div>
  ),
};
