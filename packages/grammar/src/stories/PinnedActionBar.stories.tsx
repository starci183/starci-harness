import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/PinnedActionBar', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Stack gap="section">
    <G.PinnedActionBar label="Save draft" visibility="always">
      <G.Button variant="primary" width="fill">Lưu thay đổi</G.Button>
    </G.PinnedActionBar>
    <G.PinnedActionBar
      label="Unsaved changes"
      visibility="always"
      summary={<G.Text>3 thay đổi chưa lưu</G.Text>}
      dismiss={<G.Button variant="border">Huỷ</G.Button>}
      commit={<G.Button variant="primary">Áp dụng</G.Button>}
    />
  </G.Stack>
);

/** In a page body the bar stands on the page's own ground and its command lines up with the content; on a card it stays the card's white. */
export const InPage: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <G.Page measure="narrow" header={{ breadcrumbs: 'root', title: 'Thiết lập workspace' }}>
      <G.SurfaceCard label="Thương hiệu"><G.Text>Đặt tên và thương hiệu là đủ để bắt đầu.</G.Text></G.SurfaceCard>
      <G.PinnedActionBar label="Hoàn tất" visibility="always"><G.Button variant="primary" width="fill">Hoàn tất thiết lập</G.Button></G.PinnedActionBar>
    </G.Page>
  ),
  play: async ({ canvasElement }) => {
    const bar = canvasElement.querySelector('.starci-core-pinned-action-bar');
    const root = bar?.closest('.grammar-common-root');
    if (bar == null || root == null) throw new Error('no pinned bar');
    const probe = root.appendChild(document.createElement('i'));
    probe.style.background = 'var(--background)';
    const ground = getComputedStyle(probe).backgroundColor;
    probe.remove();
    await expect(getComputedStyle(bar).backgroundColor).toBe(ground);
    const card = canvasElement.querySelector('.starci-core-surface')?.getBoundingClientRect();
    const command = bar.querySelector('[data-component="Button"]')?.getBoundingClientRect();
    await expect(Math.abs((command?.left ?? 0) - (card?.left ?? -99))).toBeLessThanOrEqual(1);
    await expect(Math.abs((command?.right ?? 0) - (card?.right ?? -99))).toBeLessThanOrEqual(1);
  },
};

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
