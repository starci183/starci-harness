import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/Mascot', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const SAMPLE_SVG = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" fill="%23e5e7eb"/><circle cx="44" cy="52" r="6" fill="%23111827"/><circle cx="76" cy="52" r="6" fill="%23111827"/><path d="M42 76q18 14 36 0" fill="none" stroke="%23111827" stroke-width="5" stroke-linecap="round"/></svg>';

const Scene = () => (
  <G.Cluster gap="section">
    <G.Mascot src={SAMPLE_SVG} size="sm" alt="Trợ lý nhỏ" assetSlot="story.mascot.sm" />
    <G.Mascot src={SAMPLE_SVG} size="md" alt="Assistant mascot" assetSlot="story.mascot.md" />
    <G.Mascot src={SAMPLE_SVG} size="lg" alt="Large mascot" assetSlot="story.mascot.lg" />
  </G.Cluster>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
