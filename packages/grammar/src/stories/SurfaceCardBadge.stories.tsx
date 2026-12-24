import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { HeroChatBubbleLeftRight } from './heroicons.js';
import { noop } from './fixtures.js';

/** A count on an icon button that stands in a card: its ring is the card's colour. */
const meta: Meta = { title: 'Surfaces/Surface card badge' };
export default meta;
type Story = StoryObj;

export const CountInCard: Story = {
  render: () => (
    <G.SurfaceCard label="Trại Tấn Dũng">
      <G.IconButton label="Tin nhắn của anh Bảy" source={HeroChatBubbleLeftRight} badge={3} badgeLabel="3 tin chưa đọc" onPress={noop} />
    </G.SurfaceCard>
  ),
};
