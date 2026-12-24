import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { Matrix, State } from './fixtures.js';
import { BookGlyph } from './fixtures.js';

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

export const FinalThreeVerified: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.Cluster gap="inline">
        <G.Text role="label.item" tone="info">Drop files to upload</G.Text>
        <G.Text role="label.item" tone="danger">File exceeds 10 MB limit</G.Text>
      </G.Cluster>

      <G.SidePanel
        label="Inspector"
        activeId="links"
        onSelect={() => undefined}
        tabs={[
          {
            id: 'links',
            icon: <G.Icon source={BookGlyph} usage="control" />,
            label: 'Backlinks',
            content: (
              <G.Section
                kind="list"
                title="Linked notes"
                empty={<G.EmptyNotice message="No linked notes" />}
                items={[
                  { id: 'note-1', title: 'Q4 Launch Plan', description: 'Updated 2 hours ago' },
                ]}
              />
            ),
          },
        ]}
      />

      <G.PrimaryRailLayout
        isDivided
        primary={
          <G.SurfaceCard label="Primary column">
            <G.Text>Main document content.</G.Text>
          </G.SurfaceCard>
        }
        rail={
          <G.SurfaceCard label="Rail column">
            <G.Text>Summary sidebar.</G.Text>
          </G.SurfaceCard>
        }
      />
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    const infoText = canvasElement.querySelector('[data-component="Text"][data-tone="info"]');
    expect(infoText).not.toBeNull();

    const panelRow = canvasElement.querySelector('li[data-component="ListRow"][data-grammar-in-side-panel="true"]');
    expect(panelRow).not.toBeNull();

    const dividedRail = canvasElement.querySelector('.starci-core-primary-rail-layout[data-grammar-layout-divided="true"] > [data-grammar-rail-region="true"]');
    expect(dividedRail).not.toBeNull();
  },
};

FinalThreeVerified.parameters = { ...{ layout: 'padded', grammar: { catalog: true } }, ...FinalThreeVerified.parameters };
