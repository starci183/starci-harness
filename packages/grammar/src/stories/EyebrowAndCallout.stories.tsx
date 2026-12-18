import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { BookGlyph, Matrix, State, noop } from './fixtures.js';

/**
 * Eyebrow (leaf) and Alert kind="callout" (Principle 6 brand accent callout vs meaning notices).
 * Draws every state in both Core and Offset Pop families, light and dark via the Storybook toolbar,
 * with real English and Vietnamese copy.
 */
const meta: Meta = { title: 'Content/Eyebrow and Callout', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

/** Eyebrow pill on default ground, on a brand band, with long text, loading shimmer, and beside a Heading. */
export const EyebrowStates: Story = {
  render: () => (
    <Matrix maxWidth={640}>
      <State label="Default ground (short and long real labels)">
        <G.Eyebrow>Product updates</G.Eyebrow>
        <G.Eyebrow>Giải pháp điều phối tự động cho đội ngũ vận hành</G.Eyebrow>
      </State>
      <State label="Brand ground (dark accent band)" direction="column">
        <div
          style={{
            padding: 'var(--grammar-inset-open)',
            borderRadius: 'var(--grammar-radius-surface)',
            background: 'var(--accent)',
          }}
        >
          <G.Eyebrow ground="brand">Built for operations teams</G.Eyebrow>
        </div>
      </State>
      <State label="isLoading: skeleton parity keeps pill geometry">
        <G.Eyebrow isLoading>Product updates</G.Eyebrow>
      </State>
      <State label="Composed beside Heading and Text in a SurfaceCard" direction="column">
        <G.SurfaceCard>
          <G.Stack gap="inline">
            <G.Eyebrow>Vận hành thông minh</G.Eyebrow>
            <G.Heading level={2}>Một nơi thống nhất cho toàn bộ quy trình chăm sóc khách hàng</G.Heading>
            <G.Text tone="muted">
              Kết nối mọi kênh nhắn tin, phân loại yêu cầu tự động và giữ quyền duyệt ở đội ngũ của bạn.
            </G.Text>
          </G.Stack>
        </G.SurfaceCard>
      </State>
    </Matrix>
  ),
  play: async ({ canvasElement }) => {
    const eyebrows = canvasElement.querySelectorAll<HTMLElement>('[data-component="Eyebrow"]');
    expect(eyebrows.length).toBeGreaterThanOrEqual(4);
    expect(eyebrows[0]?.getAttribute('data-tier')).toBe('leaf');
    expect(eyebrows[0]?.getAttribute('data-grammar-eyebrow-ground')).toBe('default');
    const brandEyebrow = canvasElement.querySelector<HTMLElement>('[data-grammar-eyebrow-ground="brand"]');
    expect(brandEyebrow).not.toBeNull();
  },
};

/**
 * Principle 6: accent callouts (`Alert kind="callout" tone="accent"`) use `--accent-soft` / `--accent-soft-foreground`
 * for brand context strips and editorial briefs (`role="note"`, no live status announcement), while meaning notices
 * (`informative`, `affirmative`, `cautionary`, `negative`) keep their meaning tones.
 */
export const AccentCalloutAndMeaningSeparation: Story = {
  render: () => (
    <Matrix maxWidth={640}>
      <State label="Brand context strip: kind='callout' tone='accent' with leading icon and action" direction="column">
        <G.Alert
          kind="callout"
          tone="accent"
          leading={<G.Icon source={BookGlyph} usage="control" />}
          title="Bạn đang liên hệ từ trang gói Doanh nghiệp"
          action={{ label: 'Đổi', onAction: noop }}
        />
      </State>
      <State label="Editorial brief: kind='callout' tone='accent' without leading icon" direction="column">
        <G.Alert
          kind="callout"
          tone="accent"
          title="Nói ngắn gọn"
          description="Dữ liệu hội thoại thuộc về tổ chức của bạn. Chúng tôi chỉ xử lý để cung cấp dịch vụ và không dùng để huấn luyện mô hình chung."
        />
      </State>
      <State label="Loading callout: skeleton parity" direction="column">
        <G.Alert
          kind="callout"
          tone="accent"
          title="Loading callout"
          description="Same anatomy under shimmers."
          isLoading
        />
      </State>
      <State label="Principle 6 contrast: meaning notices stay on meaning tones (role='status'/'alert')" direction="column">
        <G.Stack gap="inline">
          <G.Alert tone="informative" title="Informative notice stays blue (info tone, role='status')" />
          <G.Alert tone="affirmative" title="Affirmative notice stays green (success tone, role='status')" />
          <G.Alert tone="cautionary" title="Cautionary notice stays amber (warning tone, role='status')" />
          <G.Alert tone="negative" title="Negative notice stays red (danger tone, role='alert')" />
        </G.Stack>
      </State>
    </Matrix>
  ),
  play: async ({ canvasElement }) => {
    const callouts = canvasElement.querySelectorAll<HTMLElement>('[data-component="Alert"][data-grammar-alert-kind="callout"]:not([data-loading="true"])');
    expect(callouts.length).toBe(2);
    for (const callout of callouts) {
      expect(callout.getAttribute('role')).toBe('note');
      expect(callout.getAttribute('data-grammar-tone')).toBe('accent');
    }
    const informative = canvasElement.querySelector<HTMLElement>('[data-component="Alert"][data-grammar-tone="informative"]');
    expect(informative?.getAttribute('role')).toBe('status');
    const negative = canvasElement.querySelector<HTMLElement>('[data-component="Alert"][data-grammar-tone="negative"]');
    expect(negative?.getAttribute('role')).toBe('alert');
  },
};
