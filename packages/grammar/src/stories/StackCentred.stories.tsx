import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Frames/Centred stack', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

/** A centred head whose title and lead wrap (0.64.125): every line stands in the middle, and what a card under it holds keeps its start edge. */
export const WrappedHead: Story = {
  render: () => (
    <div style={{ maxWidth: '20rem' }}>
      <G.Stack gap="row" align="center">
        <G.Text tone="muted">Bảng giá</G.Text>
        <G.Heading level={2}>Một mức giá cho cả cửa hàng, thêm người không thêm tiền</G.Heading>
        <G.Text>Dùng thử mười bốn ngày với đủ tính năng, rồi chọn gói theo số khách hàng của bạn.</G.Text>
        <G.SurfaceCard><G.Text>Gói Cửa hàng gồm hộp thư, danh bạ và ba quy trình tự động cho mỗi chi nhánh.</G.Text></G.SurfaceCard>
      </G.Stack>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const stack = canvasElement.querySelector<HTMLElement>('[data-component="Stack"]');
    const words = [...(stack?.children ?? [])].filter((node) => node.matches('[data-component="Heading"], [data-component="Text"]'));
    await expect(words.length).toBe(3);
    const middle = (stack?.getBoundingClientRect().left ?? 0) + (stack?.getBoundingClientRect().width ?? 0) / 2;
    for (const node of words) {
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const line of range.getClientRects()) await expect(Math.abs(line.left + line.width / 2 - middle)).toBeLessThanOrEqual(3);
    }
    const inCard = stack?.querySelector('[data-component="SurfaceCard"] [data-component="Text"]');
    await expect(getComputedStyle(inCard as Element).textAlign).toBe('start');
  },
};
