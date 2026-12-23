import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';

/** `AvatarData.mark`: the brand mark an `Avatar` takes, in every place that takes an avatar as data (a list row, a tile, a described fact). */
const meta: Meta = { title: 'Surfaces/Avatar mark in rows', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const PROVIDER: G.AvatarData = { name: 'Facebook', mark: { logo: <G.BrandMark name={G.facebookLogo} /> } };
const NAMED: G.AvatarData = { name: 'Hoa Mộc Spa' };

export const Marks: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.Section
        kind="list"
        title="Kênh"
        empty="Chưa có kênh"
        items={[
          { id: 'provider', title: 'Facebook', description: 'Chưa tải xong ảnh trang', leading: { avatar: PROVIDER } },
          { id: 'named', title: 'Hoa Mộc Spa', description: 'Không có dấu riêng', leading: { avatar: NAMED } },
        ]}
      />
      <G.SurfaceCard kind="tile" name="Facebook" mark={{ avatar: PROVIDER }} description="Tin nhắn của trang" />
      <G.DescriptionList items={[
        { id: 'provider', description: 'Facebook', lead: { avatar: PROVIDER } },
        { id: 'named', description: 'Hoa Mộc Spa', lead: { avatar: NAMED } },
      ]} />
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelectorAll('.starci-core-avatar')).toHaveLength(5);
    // Three places, one mark each; the two without a mark keep their initials.
    const marks = [...canvasElement.querySelectorAll('[data-grammar-avatar-mark]')];
    await expect(marks).toHaveLength(3);
    for (const mark of marks) await expect(mark.querySelector('[data-grammar-brand-mark]')).not.toBeNull();
    await expect(marks.filter((mark) => mark.closest('[data-component="DescriptionList"]') !== null)).toHaveLength(1);
  },
};
