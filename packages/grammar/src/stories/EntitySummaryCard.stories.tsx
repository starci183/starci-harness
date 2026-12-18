import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix, State } from './fixtures.js';

const FIGURES: readonly [G.EntitySummaryFigure, G.EntitySummaryFigure, G.EntitySummaryFigure] = [
  { label: 'Đơn chốt', value: '48', delta: { text: '+12% tuần trước', direction: 'up', goodWhen: 'up' } },
  { label: 'Phản hồi trung bình', value: '1m 20s', delta: { text: '-18% tuần trước', direction: 'down', goodWhen: 'down' } },
  { label: 'Tỷ lệ chuyển giao', value: '6%', delta: { text: '0% tuần trước', direction: 'flat', goodWhen: 'down' } },
];

const PEOPLE: G.EntitySummaryGroup = {
  label: 'Team members',
  items: [
    { id: 'p1', name: 'Minh Quân' },
    { id: 'p2', name: 'Lan Anh' },
    { id: 'p3', name: 'Quốc Bảo' },
    { id: 'p4', name: 'Thu Hà' },
  ],
  max: 3,
  overflowLabel: (n) => `+${n} more`,
};

const meta: Meta = {
  title: 'Self/EntitySummaryCard',
};
export default meta;

type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <Matrix maxWidth={560}>
      <State label="Active agent summary with needsYou" direction="column">
        <G.EntitySummaryCard
          name="Sales AI"
          isAgent
          role="Answers product inquiries, prepares quotes and hands off approvals."
          status={{ state: 'running', label: 'Đang chạy' }}
          periodLabel="Tuần này"
          figures={FIGURES}
          needsYou={{ label: '3 khách chờ bạn duyệt báo giá', state: 'waiting' }}
          people={PEOPLE}
          href="#agent-sales"
          linkLabel="Mở Sales AI"
        />
      </State>
      <State label="Error state" direction="column">
        <G.EntitySummaryCard
          name="Support Desk"
          role="Handles post-order questions across messaging channels."
          status={{ state: 'error', label: 'Lỗi kết nối' }}
          periodLabel="Tuần này"
          figures={FIGURES}
          needsYou={{ label: 'Kênh Zalo cần kết nối lại', state: 'error' }}
          href="#agent-support"
          linkLabel="Mở Support Desk"
        />
      </State>
    </Matrix>
  ),
};

export const Loading: Story = {
  render: () => (
    <Matrix maxWidth={560}>
      <State label="Loading (skeleton parity)" direction="column">
        <G.EntitySummaryCard
          isLoading
          name="Sales AI"
          isAgent
          role="Answers product inquiries."
          status={{ state: 'running', label: 'Đang chạy' }}
          periodLabel="Tuần này"
          figures={FIGURES}
          people={PEOPLE}
          href="#agent-sales"
          linkLabel="Mở Sales AI"
        />
      </State>
    </Matrix>
  ),
};
