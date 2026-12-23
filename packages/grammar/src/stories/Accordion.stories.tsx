import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/Accordion', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Accordion
    label="Câu hỏi thường gặp"
    defaultExpandedIds={['billing']}
    items={[
      {
        id: 'billing',
        title: 'Thanh toán theo tháng hay theo năm?',
        content: <G.Text>Bạn có thể chọn chu kỳ tháng hoặc năm và đổi bất cứ lúc nào trong phần cài đặt.</G.Text>,
      },
      {
        id: 'seats',
        title: 'Có giới hạn số thành viên không?',
        content: <G.Text>Gói Business bao gồm 10 thành viên và có thể mở rộng thêm theo nhu cầu.</G.Text>,
      },
      {
        id: 'security',
        title: 'Dữ liệu khách hàng được lưu ở đâu?',
        content: <G.Text>Toàn bộ dữ liệu được mã hoá khi lưu trữ và sao lưu tự động mỗi ngày.</G.Text>,
      },
    ]}
  />
);

/** The steps of one run: on a phone each step's state line is under its name, the short one too. */
export const StepSummaries: Story = {
  render: () => (
    <G.Accordion label="Các bước" items={[
      { id: 'a', title: 'Nhận yêu cầu báo giá', summary: 'Xong · Hệ thống · 08:00 22/12', leading: { state: 'done', position: 1 }, content: <G.Text>Đầu vào</G.Text> },
      { id: 'b', title: 'Gửi báo giá', summary: 'Dừng', leading: { state: 'problem', position: 2 }, content: <G.Text>Đầu vào</G.Text> },
    ]} />
  ),
  play: async ({ canvasElement }) => {
    const isPhone = window.matchMedia('(max-width: 30rem)').matches;
    for (const head of canvasElement.querySelectorAll('[data-grammar-accordion-trigger]')) {
      const title = head.querySelector('.starci-core-generic-accordion-title')?.getBoundingClientRect();
      const summary = head.querySelector('.starci-core-generic-accordion-summary')?.getBoundingClientRect();
      if (title === undefined || summary === undefined) throw new Error('a step without its state line');
      if (isPhone) await expect(summary.top).toBeGreaterThanOrEqual(title.bottom - 1);
      else await expect(summary.top).toBeLessThan(title.bottom);
    }
  },
};

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
