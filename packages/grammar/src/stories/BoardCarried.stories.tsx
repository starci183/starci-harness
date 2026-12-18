import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';

/**
 * A BOARD CARD CARRIED OUTSIDE ITS COLUMN (`Board carriedId` + `BoardCardGhost`, Scenario 10).
 * When an overlay or demo reel lifts a card out of the board and draws `BoardCardGhost`, it passes
 * `carriedId` to `Board`: Grammar stamps `data-grammar-board-carried=""` on the source card and
 * hides it in place (`visibility: hidden`) while keeping its box geometry, so the app never queries
 * internal classes or mutates `card.style.visibility`.
 */
const meta: Meta = {
  title: 'Surfaces/Board carried card',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

const CARRIED_ROW: G.ListRowData = {
  id: 'ada',
  title: 'Ada Lovelace',
  description: 'Requested annual enterprise onboarding quote',
  badges: [{ label: 'Priority', tone: 'accent' }],
};

const COLUMNS: ReadonlyArray<G.BoardColumn> = [
  {
    id: 'new',
    title: 'New leads',
    count: 2,
    items: [
      CARRIED_ROW,
      { id: 'bo', title: 'Bo Chen', description: 'Follow-up scheduled for Thursday afternoon' },
    ],
    empty: <G.EmptyNotice message="Nothing new" />,
  },
  {
    id: 'talking',
    title: 'In conversation',
    count: 1,
    items: [{ id: 'cy', title: 'Cy Young', description: 'Reviewing security questionnaire' }],
    empty: <G.EmptyNotice message="Nobody yet" />,
  },
  {
    id: 'won',
    title: 'Won',
    count: 0,
    items: [],
    empty: <G.EmptyNotice message="Nothing won yet" />,
  },
];

const CarriedScene = ({ carriedId }: { readonly carriedId?: string }) => (
  <G.Stack gap="section">
    <G.Board label="Sales pipeline" columns={COLUMNS} {...(carriedId === undefined ? {} : { carriedId })} />
    {carriedId === undefined ? null : (
      <G.Stack gap="inline">
        <G.Heading level={3}>Carried card ghost</G.Heading>
        <G.BoardCardGhost row={CARRIED_ROW} />
      </G.Stack>
    )}
  </G.Stack>
);

const assertCarried = async ({ canvasElement }: { readonly canvasElement: HTMLElement }) => {
  const carried = G.boardCardOf(canvasElement, 'ada');
  await expect(carried).not.toBeNull();
  if (carried === null) return;
  await expect(carried.hasAttribute('data-grammar-board-carried')).toBe(true);
  await expect(carried.getAttribute('aria-hidden')).toBe('true');
  await expect(getComputedStyle(carried).visibility).toBe('hidden');
  // Preserves layout space in the column so siblings do not jump.
  const rect = carried.getBoundingClientRect();
  await expect(rect.height).toBeGreaterThan(0);
  await expect(rect.width).toBeGreaterThan(0);

  const sibling = G.boardCardOf(canvasElement, 'bo');
  await expect(sibling).not.toBeNull();
  if (sibling !== null) {
    await expect(sibling.hasAttribute('data-grammar-board-carried')).toBe(false);
    await expect(getComputedStyle(sibling).visibility).toBe('visible');
  }

  const ghost = canvasElement.querySelector<HTMLElement>('[data-component="BoardCardGhost"]');
  await expect(ghost).not.toBeNull();
  await expect(ghost?.getAttribute('data-grammar-board-ghost')).toBe('true');

  // Cloning a carried card with boardCardGhostHtml strips the carried state so the ghost is visible.
  const html = G.boardCardGhostHtml(carried);
  await expect(html.includes('data-grammar-board-carried')).toBe(false);
};

export const CarriedCoreLight: Story = {
  globals: { grammarFamily: 'core', grammarTheme: 'light' },
  render: () => <CarriedScene carriedId="ada" />,
  play: assertCarried,
};

export const CarriedCoreDark: Story = {
  globals: { grammarFamily: 'core', grammarTheme: 'dark' },
  render: () => <CarriedScene carriedId="ada" />,
  play: assertCarried,
};

export const CarriedOffsetPopLight: Story = {
  globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' },
  render: () => <CarriedScene carriedId="ada" />,
  play: assertCarried,
};

export const CarriedOffsetPopDark: Story = {
  globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' },
  render: () => <CarriedScene carriedId="ada" />,
  play: assertCarried,
};

export const Resting: Story = {
  globals: { grammarFamily: 'core', grammarTheme: 'light' },
  render: () => <CarriedScene />,
  play: async ({ canvasElement }) => {
    const ada = G.boardCardOf(canvasElement, 'ada');
    await expect(ada).not.toBeNull();
    if (ada !== null) {
      await expect(ada.hasAttribute('data-grammar-board-carried')).toBe(false);
      await expect(getComputedStyle(ada).visibility).toBe('visible');
    }
  },
};
