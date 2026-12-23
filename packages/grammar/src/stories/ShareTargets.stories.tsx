import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent } from 'storybook/test';
import * as G from '../common/index.js';
import { PlusGlyph } from './fixtures.js';

/**
 * THE ROW OF SHARE TARGETS (0.64.125). Links that open another site and the command that opens the system's share sheet stand in equal cells: the mark in
 * a quiet round tile, its name under it, the whole cell the press target. The logos are the app's.
 */
const meta: Meta = { title: 'Controls/Share targets (0.64.125)', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Logo = ({ letter, ground }: { readonly letter: string; readonly ground: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="12" fill={ground} />
    <text x="12" y="17" textAnchor="middle" fontSize="14" fontWeight="700" fill="#fff">{letter}</text>
  </svg>
);

const LINKS: ReadonlyArray<G.ShareTarget> = [
  { id: 'facebook', label: 'Facebook', logo: <Logo letter="f" ground="#0866ff" />, href: 'https://example.com/facebook' },
  { id: 'linkedin', label: 'LinkedIn', logo: <Logo letter="in" ground="#0a66c2" />, href: 'https://example.com/linkedin' },
  { id: 'zalo', label: 'Zalo', logo: <Logo letter="Z" ground="#0068ff" />, href: 'https://example.com/zalo' },
];

let pressed = 0;
const TARGETS: ReadonlyArray<G.ShareTarget> = [...LINKS, { id: 'other', label: 'Khác', source: PlusGlyph, onPress: () => { pressed += 1; } }];

/** Three links and one command in the width of a phone sheet: every cell the same box, at least 44 on both axes. */
export const LinksAndACommand: Story = {
  render: () => (
    <div style={{ maxWidth: '22rem' }}>
      <G.ShareTargets label="Chia sẻ qua" targets={TARGETS} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const cells = [...canvasElement.querySelectorAll<HTMLElement>('[data-grammar-share-target]')];
    await expect(cells.map((cell) => cell.tagName)).toEqual(['A', 'A', 'A', 'BUTTON']);
    const boxes = cells.map((cell) => cell.getBoundingClientRect());
    await expect(new Set(boxes.map((box) => `${Math.round(box.width)}x${Math.round(box.height)}@${Math.round(box.top)}`)).size).toBe(1);
    for (const box of boxes) await expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    for (const cell of cells) {
      const plate = cell.querySelector('[data-component="IconTile"], .starci-core-share-target-logo');
      const mark = plate?.getBoundingClientRect();
      await expect(getComputedStyle(plate as Element).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
      await expect(mark?.width).toBe(40);
      const name = cell.querySelector('[data-component="Text"]')?.getBoundingClientRect();
      await expect((name?.top ?? 0) >= (mark?.bottom ?? 0)).toBe(true);
      await expect(cell.scrollWidth).toBeLessThanOrEqual(cell.clientWidth);
    }
    await expect(cells[0]?.getAttribute('target')).toBe('_blank');
    const before = pressed;
    await userEvent.click(cells[3] as HTMLElement);
    await expect(pressed).toBe(before + 1);
  },
};

/** Two targets share the same row; six wrap onto a second row of the same cells in a narrow sheet. */
export const FewAndMany: Story = {
  render: () => (
    <div style={{ maxWidth: '22rem' }}>
      <G.Stack gap="section">
        <G.ShareTargets label="Chia sẻ qua hai nơi" targets={LINKS.slice(0, 2)} />
        <G.ShareTargets label="Chia sẻ qua sáu nơi" targets={[...TARGETS, ...LINKS.slice(0, 2).map((one) => ({ ...one, id: `${one.id}-2` }))]} />
      </G.Stack>
    </div>
  ),
};
