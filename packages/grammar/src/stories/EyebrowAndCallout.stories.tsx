import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { BookGlyph, Matrix, State, noop } from './fixtures.js';

/**
 * `PageHeader eyebrow` (data field, Q04=B) and `Alert kind="callout"` (Principle 6 brand accent callout vs meaning notices).
 * Draws every state in both Core and Offset Pop families, light and dark via the Storybook toolbar,
 * with real English and Vietnamese copy.
 */
const meta: Meta = { title: 'Content/PageHeader eyebrow and Callout', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

/** `PageHeader eyebrow` with short/long real labels, description, actions, and loading skeleton parity. */
export const PageHeaderEyebrowStates: Story = {
  render: () => (
    <Matrix maxWidth={800}>
      <State label="Short real eyebrow above PageHeader heading" direction="column">
        <G.Page
          header={{
            breadcrumbs: 'root',
            eyebrow: 'Product updates',
            title: 'Automation workflows',
            description: 'Connect every channel, classify requests automatically, and keep approval in your team.',
            actions: <G.Button variant="primary" onPress={noop}>Create workflow</G.Button>,
          }}
        >
          <G.Text>Workflow summary body.</G.Text>
        </G.Page>
      </State>
      <State label="Long Vietnamese eyebrow above PageHeader heading" direction="column">
        <G.Page
          header={{
            breadcrumbs: 'root',
            eyebrow: 'Giải pháp điều phối tự động cho đội ngũ vận hành',
            title: 'Một nơi thống nhất cho toàn bộ quy trình chăm sóc khách hàng',
            description: 'Theo dõi trạng thái xử lý theo thời gian thực và kiểm soát mọi thay đổi trên một bảng điều khiển.',
          }}
        >
          <G.Text>Nội dung tóm tắt quy trình chăm sóc khách hàng.</G.Text>
        </G.Page>
      </State>
      <State label="isLoading: skeleton parity keeps eyebrow pill geometry" direction="column">
        <G.Page
          isLoading
          header={{
            breadcrumbs: 'root',
            eyebrow: 'Product updates',
            title: 'Automation workflows',
            description: 'Loading page header with eyebrow.',
          }}
        >
          <G.Text>Loading workflow summary body.</G.Text>
        </G.Page>
      </State>
    </Matrix>
  ),
  play: async ({ canvasElement }) => {
    const eyebrows = canvasElement.querySelectorAll<HTMLElement>('[data-grammar-page-header-eyebrow="true"]');
    expect(eyebrows.length).toBe(3);
    const pills = canvasElement.querySelectorAll<HTMLElement>('.starci-core-page-header-eyebrow-pill');
    expect(pills.length).toBe(3);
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
