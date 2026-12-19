import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix, State } from './fixtures.js';

const meta: Meta = {
  title: 'Self/InlineStatus',
};
export default meta;

type Story = StoryObj;

export const AllStates: Story = {
  render: () => (
    <Matrix>
      <State label="Run and step states" direction="column">
        <G.InlineStatus state="done" label="Đã xong" meta="2 phút trước" />
        <G.InlineStatus state="running" label="Đang chạy" meta="bước 3/5" />
        <G.InlineStatus state="waiting" label="Chờ duyệt" meta="từ 14:20" />
        <G.InlineStatus state="error" label="Thất bại" meta="hết thời gian chờ" />
        <G.InlineStatus state="ask" label="Hỏi bạn" />
        <G.InlineStatus state="pending" label="Tạm dừng" />
        <G.InlineStatus state="expired" label="Hết hạn" />
        <G.InlineStatus state="stopped" label="Đã dừng" />
        <G.InlineStatus state="idle" label="Chưa chạy" />
      </State>
    </Matrix>
  ),
};

export const Loading: Story = {
  render: () => (
    <Matrix>
      <State label="Loading (isLoading skeleton)" direction="column">
        <G.InlineStatus state="done" label="Đã xong" meta="2 phút trước" isLoading />
        <G.InlineStatus state="running" label="Đang chạy" isLoading />
      </State>
    </Matrix>
  ),
};
