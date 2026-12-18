import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { Matrix, State } from './fixtures.js';

/**
 * PrimaryRailLayout: dominant primary region beside one subordinate rail, collapsing to one column when constrained.
 * Covers Core & Offset Pop, light & dark via Storybook globals.
 */
const meta: Meta = { title: 'Layout/PrimaryRailLayout', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const PrimaryCard = () => (
  <G.SurfaceCard>
    <G.Stack gap="inline">
      <G.Heading level={2}>Chiến dịch chăm sóc khách hàng tháng 12</G.Heading>
      <G.Text tone="muted">
        Gửi lời nhắc lịch hẹn tự động qua Zalo OA trước 24 giờ và chuyển ngay về tư vấn viên khi khách yêu cầu đổi giờ.
      </G.Text>
    </G.Stack>
  </G.SurfaceCard>
);

const RailCard = () => (
  <G.SurfaceCard>
    <G.Stack gap="inline">
      <G.Sublabel>Tóm tắt trạng thái</G.Sublabel>
      <G.Text isStrong>Đang hoạt động</G.Text>
      <G.Text tone="muted">128 lượt gửi thành công · 3 lượt chờ duyệt</G.Text>
    </G.Stack>
  </G.SurfaceCard>
);

/** Trailing rail, leading divided rail, rail-first collapse, and primary-only (absent rail). */
export const Variants: Story = {
  render: () => (
    <Matrix maxWidth={960}>
      <State label="Trailing rail (default)" direction="column">
        <G.PrimaryRailLayout primary={<PrimaryCard />} rail={<RailCard />} />
      </State>
      <State label="Leading rail, divided, rail-first on collapse" direction="column">
        <G.PrimaryRailLayout
          primary={<PrimaryCard />}
          rail={<RailCard />}
          railPosition="leading"
          railWidth="compact"
          collapsedOrder="rail-first"
          isDivided
        />
      </State>
      <State label="Primary only (no rail)" direction="column">
        <G.PrimaryRailLayout primary={<PrimaryCard />} />
      </State>
    </Matrix>
  ),
  play: async ({ canvasElement }) => {
    const layouts = canvasElement.querySelectorAll<HTMLElement>('[data-component="PrimaryRailLayout"]');
    expect(layouts.length).toBe(3);
  },
};
