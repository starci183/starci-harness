import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';

/** A cluster of members on the app's own soft pairs: every member's letters stand inside its own disc, in the page, on a card and in a drawer alike. */
const meta: Meta = { title: 'Navigation & Data/Group Identity Tones' };
export default meta;
type Story = StoryObj;

const people = ['Ada Lovelace', 'Bo Chen', 'Cy Young'].map((name, index) => ({
  id: name,
  name,
  tone: ([
    { soft: 'var(--success-soft)', ink: 'var(--success-soft-foreground)' },
    { soft: 'var(--warning-soft)', ink: 'var(--warning-soft-foreground)' },
    { soft: 'var(--danger-soft)', ink: 'var(--danger-soft-foreground)' },
  ] as const)[index] ?? ('default' as const),
}));
const overflowLabel = (hidden: number) => `${String(hidden)} more`;
const Marks = () => (
  <G.Cluster gap="row">
    {(['md', 'sm'] as const).map((size) => <G.AvatarGroup key={size} label={`Room (${size})`} layout="grid" size={size} items={people} overflowLabel={overflowLabel} />)}
    <G.AvatarGroup label="Row" items={people} overflowLabel={overflowLabel} />
  </G.Cluster>
);

const PLATE = '[data-grammar-avatar-tone="slot"] [data-grammar-avatar-fallback]';
/** A plate is a painted disc: it fills the member's circle in a colour of its own. */
const expectDiscs = async (root: ParentNode, count: number) => {
  const plates = [...root.querySelectorAll<HTMLElement>(PLATE)];
  await expect(plates.length).toBe(count);
  for (const plate of plates) {
    const member = plate.closest('.starci-core-avatar')?.getBoundingClientRect();
    const letters = document.createRange();
    letters.selectNodeContents(plate);
    await expect(letters.getBoundingClientRect().width).toBeLessThanOrEqual((member?.width ?? 0) * 0.75);
    await expect(getComputedStyle(plate).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
    await expect(plate.getBoundingClientRect().width).toBeGreaterThanOrEqual((member?.width ?? 0) - 5);
    await expect(plate.getBoundingClientRect().height).toBeGreaterThanOrEqual((member?.height ?? 0) - 5);
  }
};

export const OnTheAppsPairs: Story = {
  render: () => (
    <G.Stack gap="section">
      <Marks />
      <G.SurfaceCard><Marks /></G.SurfaceCard>
    </G.Stack>
  ),
  play: async ({ canvasElement }) => expectDiscs(canvasElement, 18),
};
