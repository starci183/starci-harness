import type { Meta, StoryObj } from '@storybook/react-vite';
import type { CSSProperties } from 'react';
import * as G from '../common/index.js';
import { Matrix, State, familyScope, noop, placeholderImage } from './fixtures.js';

/**
 * Hero: the opening or closing hero of a page. Splits copy beside media on wide viewports; when `media` is omitted,
 * it centres its copy column automatically (no `align` look prop). Works in both Core and Offset Pop, light and dark.
 */
const meta: Meta = {
  title: 'Composites/Hero',
};
export default meta;

type Story = StoryObj;

const SAMPLE_CRUMBS = {
  label: 'Breadcrumb',
  items: [
    { id: 'home', label: 'Resources', href: '#resources' },
    { id: 'legal', label: 'Privacy policy' },
  ],
};

/** With media: copy at inline start, media beside it on wide viewports (64rem+), stacked on phones. */
export const SplitWithMedia: Story = {
  render: () => (
    <G.Hero
      eyebrow="Operations workspace"
      title="Run daily customer operations from one calm workspace"
      description="Route incoming orders, approvals and follow-ups through clear workflows while keeping every decision visible to your team."
      primaryAction={{ label: 'Start free trial', onPress: noop, endArrow: true }}
      secondaryAction={{ label: 'Book a walkthrough', href: '#walkthrough' }}
      note="No credit card required. Cancel any time."
      media={
        <G.Image src={placeholderImage('Workspace overview')} alt="Workspace overview showing active runs and team queue" width={1200} height={675} ratio="16:9" fit="cover" />
      }
    />
  ),
};

/** Without media: Hero centres its copy column, heading, actions, note and supporting content automatically. */
export const CentredWithoutMedia: Story = {
  render: () => (
    <G.Hero
      headingLevel={2}
      eyebrow="Ready when your team is"
      title="Keep humans in the lead while routine work runs itself"
      description="Connect your existing channels in minutes and review every action before it reaches a customer."
      primaryAction={{ label: 'Create workspace', onPress: noop, endArrow: true }}
      secondaryAction={{ label: 'Read documentation', href: '#docs' }}
      note="Human Leads. AI Operates. System Learns."
    />
  ),
};

/** With breadcrumbs and supporting content (resources header, picker, or status strip pattern). */
export const WithBreadcrumbsAndSupporting: Story = {
  render: () => (
    <Matrix>
      <State label="Centred (no media) with breadcrumbs and search" direction="column">
        <G.Hero
          breadcrumbs={SAMPLE_CRUMBS}
          title="Help centre and operational guides"
          description="Search step-by-step setup notes, billing rules and workspace policies."
          supporting={
            <G.SearchField label="Search guides" isLabelHidden placeholder="Search workflows, roles, billing..." clearLabel="Clear search" />
          }
        />
      </State>
      <State label="Split (with media) with breadcrumbs and status strip" direction="column">
        <G.Hero
          breadcrumbs={SAMPLE_CRUMBS}
          title="Privacy policy and data handling"
          description="How customer records, conversation logs and workspace exports are stored and retained."
          supporting={
            <G.Cluster gap="inline">
              <G.Badge tone="success" isDot>Active</G.Badge>
              <G.Badge tone="muted">Updated 2026-12-01</G.Badge>
            </G.Cluster>
          }
          media={
            <G.SurfaceCard label="Quick summary">
              <G.DescriptionList
                items={[
                  { id: 'region', term: 'Primary region', description: 'Singapore (ap-southeast-1)' },
                  { id: 'retention', term: 'Audit log retention', description: '365 days' },
                  { id: 'export', term: 'Workspace export', description: 'On demand, JSON and CSV' },
                ]}
              />
            </G.SurfaceCard>
          }
        />
      </State>
    </Matrix>
  ),
};

/** Skeleton parity: loading state keeps the hero layout box under a shimmer. */
export const Loading: Story = {
  render: () => (
    <G.Hero
      isLoading
      eyebrow="Operations workspace"
      title="Run daily customer operations from one calm workspace"
      description="Route incoming orders, approvals and follow-ups through clear workflows."
      primaryAction={{ label: 'Start free trial', onPress: noop }}
      secondaryAction={{ label: 'Book a walkthrough', href: '#walkthrough' }}
      note="No credit card required."
      media={<G.Skeleton shape="rect" ratio="wide" />}
    />
  ),
};

/** Long translated Vietnamese copy, narrow 360px phone container, and foreign theme tokens. */
export const LongCopyNarrowAndForeignTheme: Story = {
  parameters: { grammar: { catalog: true } },
  render: (_, { globals }) => (
    <Matrix>
      <State label="Narrow phone container (360px), Vietnamese copy" direction="column">
        <div style={{ inlineSize: '22.5rem', border: '1px solid var(--border)', paddingInline: 'var(--grammar-inset)' }}>
          <G.Hero
            eyebrow="Trung tâm vận hành doanh nghiệp"
            title="Điều phối quy trình chăm sóc khách hàng và phê duyệt tự động trong một không gian thống nhất"
            description="Theo dõi tiến độ xử lý đơn hàng, phản hồi tin nhắn và kiểm soát mọi thay đổi quan trọng trước khi gửi đi."
            primaryAction={{ label: 'Bắt đầu dùng thử miễn phí', onPress: noop, endArrow: true }}
            secondaryAction={{ label: 'Xem hướng dẫn triển khai', href: '#guides' }}
            note="Không yêu cầu thẻ tín dụng. Dừng bất cứ lúc nào."
          />
        </div>
      </State>
      <State label="Foreign theme tokens (teal accent, warm stone ground, tight radius)" direction="column">
        <G.GrammarRoot {...familyScope(globals)}>
          <div
            style={{
              '--accent': 'oklch(52% 0.14 185)',
              '--accent-foreground': 'oklch(99% 0 0)',
              '--background': 'oklch(97.5% 0.01 85)',
              '--surface': 'oklch(99.5% 0.005 85)',
              '--foreground': 'oklch(22% 0.01 85)',
              '--muted': 'oklch(48% 0.01 85)',
              '--border': 'oklch(86% 0.01 85)',
              '--radius': '0.25rem',
              padding: 'var(--grammar-inset)',
              background: 'var(--background)',
              color: 'var(--foreground)',
            } as CSSProperties}
          >
            <G.Hero
              eyebrow="Foreign palette check"
              title="Hero reads every colour and corner from theme tokens"
              description="No hardcoded palette values or shadows inside Hero CSS."
              primaryAction={{ label: 'Continue', onPress: noop }}
              secondaryAction={{ label: 'Learn more', href: '#more' }}
            />
          </div>
        </G.GrammarRoot>
      </State>
    </Matrix>
  ),
};
