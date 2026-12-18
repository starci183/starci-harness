import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { Matrix, placeholderImage, State } from './fixtures.js';

/**
 * A19-23: Generic asymmetric BentoGrid/BentoCell (layout-only frame wrapping SurfaceCard, with BentoContext for featured),
 * TierScale (composite), and MediaRow (frame).
 *
 * Rendered across Core and Offset Pop families, light and dark modes via the Storybook toolbar.
 */
const meta: Meta = {
  title: 'Layout/BentoGrid, TierScale and MediaRow',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

/** Asymmetric 6-column BentoGrid composing SurfaceCard inside layout-only BentoCell (with BentoContext for featured). */
export const AsymmetricBentoGrid: Story = {
  render: () => (
    <Matrix maxWidth={1040}>
      <State label="6-column BentoGrid with 4 / 2 / 3 / 3 spans" direction="column">
        <G.BentoGrid label="Platform capabilities">
          <G.BentoCell span={4} isFeatured>
            <G.SurfaceCard ariaLabel="Automated approvals">
              <G.Stack gap="row">
                <G.Badge tone="accent">Automated approvals</G.Badge>
                <G.Heading level={3} scale="title">Every outbound action pauses for owner confirmation</G.Heading>
                <G.Text tone="muted">
                  Rules route invoices, refunds, and customer messages through a single review queue with audit logs.
                </G.Text>
                <G.ProportionBar
                  label="Monthly workflow distribution"
                  empty={<G.Text tone="muted">No runs recorded this month.</G.Text>}
                  parts={[
                    { id: 'auto', label: 'Completed', value: 68, tone: 'success' },
                    { id: 'review', label: 'Awaiting approval', value: 24, tone: 'warning' },
                    { id: 'manual', label: 'Escalated', value: 8, tone: 'neutral' },
                  ]}
                />
              </G.Stack>
            </G.SurfaceCard>
          </G.BentoCell>
          <G.BentoCell span={2}>
            <G.SurfaceCard ariaLabel="Live throughput">
              <G.Stack gap="row">
                <G.Heading level={3} scale="title">Live throughput</G.Heading>
                <G.Text role="figure" unit="runs/day">1,420</G.Text>
                <G.Text role="caption" tone="muted">Measured across active workspaces over the past 30 days.</G.Text>
              </G.Stack>
            </G.SurfaceCard>
          </G.BentoCell>
          <G.BentoCell span={3}>
            <G.SurfaceCard ariaLabel="Shared workspace memory">
              <G.Stack gap="row">
                <G.Image src={placeholderImage('Operations console', 210)} alt="Operations console overview" ratio="16:9" fit="cover" />
                <G.Stack gap="identity">
                  <G.Heading level={3} scale="title">Shared workspace memory</G.Heading>
                  <G.Text tone="muted">Policies, SOPs, and customer history stay indexed beside every run.</G.Text>
                </G.Stack>
              </G.Stack>
            </G.SurfaceCard>
          </G.BentoCell>
          <G.BentoCell span={3}>
            <G.SurfaceCard ariaLabel="Role-scoped credentials">
              <G.Stack gap="row">
                <G.Heading level={3} scale="title">Role-scoped credentials</G.Heading>
                <G.Text tone="muted">Each connector runs with least-privilege tokens and automatic expiry alerts.</G.Text>
                <G.Link href="#security" variant="head">Read security model</G.Link>
              </G.Stack>
            </G.SurfaceCard>
          </G.BentoCell>
        </G.BentoGrid>
      </State>
    </Matrix>
  ),
  play: async ({ canvasElement }) => {
    const cells = canvasElement.querySelectorAll('[data-component="BentoCell"]');
    await expect(cells.length).toBe(4);
    await expect(cells[0]?.getAttribute('data-grammar-bento-span')).toBe('4');
    await expect(cells[0]?.getAttribute('data-grammar-bento-featured')).toBe('true');
    const featuredSurface = cells[0]?.querySelector('[data-grammar-in-bento-featured="true"]');
    await expect(featuredSurface).not.toBeNull();
  },
};

/** TierScale in both forms: horizontal peer `levels` (autonomy scale A..E) and stepped `ladder` (commitment rungs). */
export const TierScales: Story = {
  render: () => (
    <Matrix maxWidth={1040}>
      <State label='TierScale kind="levels" (peer levels A to E with current level D)' direction="column">
        <G.TierScale
          label="Autonomy levels"
          kind="levels"
          items={[
            { id: 'a', marker: 'A', title: 'Observe only', description: 'Reads incoming data and drafts notes without touching external tools.' },
            { id: 'b', marker: 'B', title: 'Suggest reply', description: 'Prepares responses and checklists for a teammate to send manually.' },
            { id: 'c', marker: 'C', title: 'Run internal', description: 'Updates internal trackers and routes tasks inside the workspace.' },
            { id: 'd', marker: 'D', title: 'Act on approval', description: 'Executes customer-facing actions once an owner confirms.', state: 'current' },
            { id: 'e', marker: 'E', title: 'Scheduled autonomy', description: 'Runs pre-approved recurring workflows within strict spend caps.' },
          ]}
        />
      </State>
      <State label='TierScale kind="ladder" (stepped maturity ladder with tentative rung)' direction="column">
        <G.TierScale
          label="Verification ladder"
          kind="ladder"
          items={[
            { id: 'l1', marker: '01', title: 'Schema validation', description: 'Every incoming payload is verified against typed field contracts.' },
            { id: 'l2', marker: '02', title: 'Policy guardrails', description: 'Approval thresholds and rate limits run before external calls.' },
            { id: 'l3', marker: '03', title: 'Human audit sample', description: 'Weekly review of completed runs by the operations lead.' },
            { id: 'l4', marker: '04', title: 'Business outcome goal', description: 'Quarterly margin target reviewed with finance leadership.', state: 'tentative' },
          ]}
        />
      </State>
    </Matrix>
  ),
  play: async ({ canvasElement }) => {
    const current = canvasElement.querySelectorAll('[data-grammar-tier-state="current"]');
    await expect(current.length).toBe(1);
    await expect(current[0]?.getAttribute('aria-current')).toBe('step');
    const tentative = canvasElement.querySelectorAll('[data-grammar-tier-state="tentative"]');
    await expect(tentative.length).toBe(1);
  },
};

/** TierScale inside a loading SurfaceCard region (exercises `withRegionInert` region loading parity). */
export const TierScaleLoading: Story = {
  render: () => (
    <Matrix maxWidth={1040}>
      <State label="TierScale inside loading SurfaceCard region" direction="column">
        <G.SurfaceCard label="Thang phân quyền trợ lý" isLoading>
          <G.TierScale
            label="Autonomy levels"
            kind="levels"
            items={[
              { id: 'a', marker: 'A', title: 'Quan sát', description: 'Đọc dữ liệu đến và ghi chú nội bộ, chưa chạm công cụ ngoài.' },
              { id: 'b', marker: 'B', title: 'Gợi ý phản hồi', description: 'Soạn sẵn câu trả lời để nhân viên kiểm tra trước khi gửi.' },
              { id: 'c', marker: 'C', title: 'Hành động có duyệt', description: 'Thực thi ngay sau khi chủ cửa hàng bấm xác nhận.', state: 'current' },
            ]}
          />
        </G.SurfaceCard>
      </State>
    </Matrix>
  ),
  play: async ({ canvasElement }) => {
    const scale = canvasElement.querySelector('[data-component="TierScale"]');
    await expect(scale).not.toBeNull();
  },
};

/** MediaRow pairing media beside copy inside a card or message frame (start and end media positions). */
export const MediaRowsInContext: Story = {
  render: () => (
    <Matrix maxWidth={560}>
      <State label='MediaRow mediaPosition="start" inside a SurfaceCard' direction="column">
        <G.SurfaceCard label="Walkthrough clip">
          <G.MediaRow
            media={<G.Image src={placeholderImage('Order sync demo', 340)} alt="Order sync walkthrough frame" ratio="16:9" fit="cover" />}
          >
            <G.Stack gap="identity">
              <G.Text isStrong>Syncing purchase orders to accounting</G.Text>
              <G.Text role="caption" tone="muted">
                Shows how line items map to ledger accounts and pause when totals exceed the approval cap.
              </G.Text>
            </G.Stack>
          </G.MediaRow>
        </G.SurfaceCard>
      </State>
      <State label='MediaRow mediaPosition="end" inside a narrow container' direction="column">
        <G.SurfaceCard label="Release highlight">
          <G.MediaRow
            mediaPosition="end"
            media={<G.Image src={placeholderImage('Audit log export', 160)} alt="Audit log export preview" ratio="4:3" fit="cover" />}
          >
            <G.Stack gap="identity">
              <G.Text isStrong>CSV and JSON audit exports</G.Text>
              <G.Text role="caption" tone="muted">
                Download signed approval records filtered by department or date range.
              </G.Text>
            </G.Stack>
          </G.MediaRow>
        </G.SurfaceCard>
      </State>
    </Matrix>
  ),
  play: async ({ canvasElement }) => {
    const rows = canvasElement.querySelectorAll('[data-component="MediaRow"]');
    await expect(rows.length).toBe(2);
    const endRow = canvasElement.querySelector('[data-grammar-media-position="end"]');
    await expect(endRow).not.toBeNull();
  },
};
