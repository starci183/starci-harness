import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';

/**
 * SINGLE OWNER OF COUNT PILLS (`Badge kind="count"` + `OverlayCountContext`, A13-01).
 * Every numeric/overflow count across Tabs, Sidebar, BottomNav, DropdownMenu, Board, IconButton,
 * TopBar, Ribbon, and AvatarGroup is rendered by `Badge kind="count"`. Host surface needs
 * (opaque backing over overlapping icons, board column headers, circular avatar-group overflow)
 * come from `OverlayCountContext` — never look props and never duplicate count-pill CSS.
 */
const meta: Meta = {
  title: 'Status/Badge count',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

const CountScene = () => (
  <G.Stack gap="section">
    <G.Stack gap="inline">
      <G.Heading level={3}>Direct count pills across tones</G.Heading>
      <G.Cluster gap="inline">
        <G.Badge kind="count" tone="neutral">3</G.Badge>
        <G.Badge kind="count" tone="accent">12</G.Badge>
        <G.Badge kind="count" tone="info">7</G.Badge>
        <G.Badge kind="count" tone="success">24</G.Badge>
        <G.Badge kind="count" tone="warning">5</G.Badge>
        <G.Badge kind="count" tone="danger">99+</G.Badge>
        <G.Badge kind="count" tone="muted">0</G.Badge>
        <G.Badge kind="count" isLoading>12</G.Badge>
      </G.Cluster>
    </G.Stack>

    <G.Stack gap="inline">
      <G.Heading level={3}>Host compositions using Badge kind=&quot;count&quot;</G.Heading>
      <G.Tabs
        label="Inbox filters"
        kind="filter"
        selectedKey="pending"
        onSelect={() => undefined}
        items={[
          { id: 'all', label: 'All messages', count: 42 },
          { id: 'pending', label: 'Needs reply', count: 8, isAttention: true },
        ]}
      />
      <G.Cluster gap="row">
        <G.IconButton label="Notifications" glyph="close" badge={14} badgeLabel="14 unread" />
        <G.AvatarGroup
          label="Project team"
          overflowLabel={(hidden) => `+${hidden} more`}
          items={[
            { id: 'a', name: 'Ada Lovelace' },
            { id: 'b', name: 'Bo Chen' },
            { id: 'c', name: 'Cy Young' },
            { id: 'd', name: 'Di Prince' },
            { id: 'e', name: 'Eli Vance' },
          ]}
          max={3}
        />
      </G.Cluster>
      <G.Board
        label="Pipeline"
        columns={[
          {
            id: 'open',
            title: 'Open',
            count: 2,
            items: [
              { id: 'r1', title: 'Quarterly renewal', description: 'Waiting on finance sign-off' },
              { id: 'r2', title: 'Security review', description: 'Questionnaire received' },
            ],
            empty: <G.EmptyNotice message="Nothing open" />,
          },
        ]}
      />
    </G.Stack>
  </G.Stack>
);

const assertCountBadges = async ({ canvasElement }: { readonly canvasElement: HTMLElement }) => {
  const counts = [...canvasElement.querySelectorAll<HTMLElement>('[data-component="Badge"][data-kind="count"]')];
  // 8 direct + 2 tabs + 1 icon button + 1 avatar overflow + 1 board column = 13 count badges
  await expect(counts.length).toBeGreaterThanOrEqual(13);

  const iconBadge = canvasElement.querySelector<HTMLElement>('.starci-core-icon-button-badge [data-component="Badge"][data-kind="count"]');
  await expect(iconBadge).not.toBeNull();
  await expect(iconBadge?.getAttribute('data-grammar-overlay-count')).toBe('true');

  const boardBadge = canvasElement.querySelector<HTMLElement>('[data-grammar-board-count] [data-component="Badge"][data-kind="count"]');
  await expect(boardBadge).not.toBeNull();
  await expect(boardBadge?.getAttribute('data-grammar-count-host')).toBe('board');

  const avatarOverflow = canvasElement.querySelector<HTMLElement>('[data-grammar-avatar-overflow-mark] [data-component="Badge"][data-kind="count"]');
  await expect(avatarOverflow).not.toBeNull();
  await expect(avatarOverflow?.getAttribute('data-grammar-count-host')).toBe('avatar-overflow');
};

export const CoreLight: Story = {
  globals: { grammarFamily: 'core', grammarTheme: 'light' },
  render: () => <CountScene />,
  play: assertCountBadges,
};

export const CoreDark: Story = {
  globals: { grammarFamily: 'core', grammarTheme: 'dark' },
  render: () => <CountScene />,
  play: assertCountBadges,
};

export const OffsetPopLight: Story = {
  globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' },
  render: () => <CountScene />,
  play: assertCountBadges,
};

export const OffsetPopDark: Story = {
  globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' },
  render: () => <CountScene />,
  play: assertCountBadges,
};
