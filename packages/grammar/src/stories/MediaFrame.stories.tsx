import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/MediaFrame', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const SAMPLE_IMG = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><rect width="640" height="360" fill="%23e5e7eb"/><rect x="48" y="48" width="544" height="264" rx="16" fill="%23ffffff"/><rect x="80" y="96" width="220" height="24" rx="6" fill="%23111827"/><rect x="80" y="140" width="380" height="16" rx="4" fill="%239ca3af"/></svg>';

const Scene = () => (
  <G.Stack gap="section">
    <G.MediaFrame
      aspect="landscape"
      assetSlot="story.media-frame.overview"
      media={<G.Image src={SAMPLE_IMG} alt="Màn hình tổng quan đơn hàng" assetSlot="story.media-frame.image" />}
      caption="Màn hình tổng quan đơn hàng theo thời gian thực."
    />
    <G.MediaFrame
      aspect="landscape"
      treatment="plain"
      assetSlot="story.media-frame.plain"
      media={<G.Image src={SAMPLE_IMG} alt="Minh hoạ không viền" assetSlot="story.media-frame.plain-image" />}
    />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
