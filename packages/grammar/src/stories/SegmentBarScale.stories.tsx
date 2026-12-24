import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Navigation & Data/Segment bar scale', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const series: readonly G.SegmentBarSeries[] = [
  { id: 'taken', label: 'Đang dùng', tone: 'info' },
  { id: 'spare', label: 'Đã giữ, chưa dùng', tone: 'warning' },
];
const rows: readonly G.SegmentBarRow[] = [
  { id: 'r1', label: 'kiểm thử đơn hàng, việc bao-gia-moi', values: { taken: 14, spare: 4 }, valueLabel: 'dùng 14 GB, giữ 18 GB' },
  { id: 'r2', label: 'dựng trang web, việc quyet-toan', values: { taken: 15, spare: 2 }, valueLabel: 'dùng 15 GB, giữ 17 GB' },
  { id: 'r3', label: 'kiểm thử tích hợp, việc lich-thu-hoach', values: { taken: 11, spare: 3 }, valueLabel: 'dùng 11 GB, giữ 14 GB' },
  { id: 'r4', label: 'kiểm tra mã, việc don-dh0123', values: { taken: 3, spare: 1 }, valueLabel: 'dùng 3 GB, giữ 4 GB' },
];

/** Rows whose words differ in width: every track starts and ends at the same place. */
export const OneScale: Story = {
  render: () => <G.SegmentBar label="Ai đang giữ RAM" series={series} rows={rows} empty={null} />,
};

/** The whole and who holds it, over the same parts: rows of one chart, one legend. */
export const TotalAndHolders: Story = {
  render: () => (
    <G.SegmentBar
      label="Ai đang giữ RAM"
      series={[
        { id: 'taken', label: 'Đang dùng', tone: 'info', valueLabel: '43 GB' },
        { id: 'spare', label: 'Đã giữ, chưa dùng', tone: 'warning', valueLabel: '10 GB' },
        { id: 'free', label: 'Còn trống', tone: 'neutral', valueLabel: '4 GB' },
      ]}
      rows={[{ id: 'all', label: 'Cả máy', values: { taken: 43, spare: 10, free: 4 }, valueLabel: 'giữ 53 trong 57 GB' }, ...rows]}
      empty={null}
    />
  ),
};
