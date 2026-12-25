import type { CSSProperties } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

/*
 * DOCS FRAME & ASYMMETRIC PAIR GRID (A19-21):
 * - `DocsFrame` arranges a primary article beside an optional leading contents rail and an optional trailing on-this-page aside.
 * - `Grid kind="pair" relation="narrative-media"` pairs narrative copy (5fr) beside a wider media or summary showcase (7fr) from 48rem.
 * - `Link` keeps a >= 44px touch target automatically on a phone (a touch screen, or at most 40rem wide), with no prop.
 */
const meta: Meta = { title: 'Frames/DocsFrame (A19-21)' };
export default meta;
type Story = StoryObj;

const VIEWPORTS = {
  phone375: { name: 'Phone 375 x 812', styles: { width: '375px', height: '812px' }, type: 'mobile' },
  desktop1280: { name: 'Desktop 1280 x 800', styles: { width: '1280px', height: '800px' }, type: 'desktop' },
} as const;

const at = (value: keyof typeof VIEWPORTS) => ({
  parameters: { viewport: { options: VIEWPORTS } },
  globals: { viewport: { value, isRotated: false } },
});

const ContentsRail = () => (
  <G.Stack gap="inline">
    <G.Text role="label.item">Getting started</G.Text>
    <G.Link href="#overview" isCurrent>Overview</G.Link>
    <G.Link href="#install">Installation</G.Link>
    <G.Link href="#workspaces">Workspaces</G.Link>
    <G.Link href="#permissions">Permissions</G.Link>
  </G.Stack>
);

const OnThisPageAside = () => (
  <G.Stack gap="inline">
    <G.Text role="label.item">On this page</G.Text>
    <G.Link href="#prerequisites" variant="plain">Prerequisites</G.Link>
    <G.Link href="#architecture" variant="plain">Architecture</G.Link>
    <G.Link href="#next-steps" variant="plain">Next steps</G.Link>
  </G.Stack>
);

const SampleArticle = () => (
  <G.Stack gap="section">
    <G.Stack gap="row">
      <G.Heading level={1}>Workspace architecture</G.Heading>
      <G.Text tone="muted">
        Every workspace isolates data, automation runs, and connected accounts behind one tenant boundary.
      </G.Text>
    </G.Stack>
    <G.SurfaceCard>
      <G.Stack gap="row">
        <G.Heading level={2}>Prerequisites</G.Heading>
        <G.Text>
          Provision a workspace owner account and connect at least one channel before enabling automated routing.
        </G.Text>
        <G.Link href="#channels" variant="head">Configure channels</G.Link>
      </G.Stack>
    </G.SurfaceCard>
  </G.Stack>
);

export const ThreeRailsDesktop: Story = {
  ...at('desktop1280'),
  render: () => (
    <G.DocsFrame
      label="Help centre documentation"
      navigation={<ContentsRail />}
      navigationLabel="Documentation contents"
      aside={<OnThisPageAside />}
      asideLabel="On this page"
    >
      <SampleArticle />
    </G.DocsFrame>
  ),
};

export const ThreeRailsPhone: Story = {
  ...at('phone375'),
  render: () => (
    <G.DocsFrame
      label="Help centre documentation"
      navigation={<ContentsRail />}
      navigationLabel="Documentation contents"
      aside={<OnThisPageAside />}
      asideLabel="On this page"
    >
      <SampleArticle />
    </G.DocsFrame>
  ),
};

export const ArticleWithAside: Story = {
  ...at('desktop1280'),
  render: () => (
    <G.DocsFrame label="Release notes" aside={<OnThisPageAside />} asideLabel="On this page">
      <SampleArticle />
    </G.DocsFrame>
  ),
};

export const NarrativeMediaSplit: Story = {
  ...at('desktop1280'),
  render: () => (
    <G.Grid
      kind="pair"
      relation="narrative-media"
      leading={
        <G.Stack gap="row">
          <G.Heading level={2}>Shared business memory</G.Heading>
          <G.Text tone="muted">
            Keep playbooks, pricing rules, and customer context in one structured vault that every workflow reads.
          </G.Text>
          <G.Link href="#vault" variant="head">Explore Business Brain</G.Link>
        </G.Stack>
      }
      trailing={
        <G.SurfaceCard>
          <G.Stack gap="row">
            <G.Heading level={3}>Live workspace summary</G.Heading>
            <G.Text>128 verified rules · 42 active workflows · 99.9% SLA</G.Text>
          </G.Stack>
        </G.SurfaceCard>
      }
    />
  ),
};

/** On a phone: the list of articles in its card, then the outline of this one, named, then the article. The chosen row keeps the card's inset. */
export const OutlineAsideOnPhone: Story = {
  ...at('phone375'),
  // The story has no site header for the bar to stick under.
  decorators: [(Story) => <div style={{ '--starci-core-rail-offset': '0px' } as CSSProperties}><Story /></div>],
  render: () => (
    <G.DocsFrame
      label="Sổ tay trại"
      navigation={<G.Section kind="list" title="Bài" empty="Chưa có bài" items={[{ id: 'a', title: 'Cho ăn', isCurrent: true, onPress: () => undefined }, { id: 'b', title: 'Thay nước', onPress: () => undefined }]} />}
      navigationLabel="Bài"
      aside={<G.TableOfContents title="Trong bài này" items={[{ id: 'prerequisites', label: 'Chuẩn bị' }, { id: 'architecture', label: 'Các bước' }]} />}
      asideLabel="Trong bài này"
    >
      <SampleArticle />
    </G.DocsFrame>
  ),
};
