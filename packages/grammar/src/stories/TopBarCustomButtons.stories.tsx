import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';
import * as G from '../common/index.js';
import { BellGlyph } from './fixtures.js';
import { EllipsisGlyph } from './fixtures.js';

/**
 * contexts/ui/use/button/app-bar.yaml (0.37.15): `TopBar customButtons` are round outline icon buttons in the end cluster BEFORE the app's fixed cluster (language, theme, account), with an
 * attention dot when `badge`. At phone width only the first stays in the bar; the rest are the entries `useTopBarOverflowEntries()` gives the account menu.
 */
const meta: Meta = { title: 'Surfaces/Top bar custom buttons' };
export default meta;
type Story = StoryObj;

const noop = () => undefined;

const Account = () => {
  const overflow = G.useTopBarOverflowEntries();
  return (
    <G.DropdownMenu
      placement="bottom end"
      entries={[{ id: 'account', label: 'Account' }, ...overflow]}
      trigger={<G.Avatar name="Alex Morgan" size="md" onPress={() => undefined} />}
    />
  );
};

const Bar = () => (
  <G.TopBar
    position="static"
    brand={<G.IdentityLockup title="Acme" subtitle="Store" />}
    customButtons={[
      { id: 'bell', glyph: 'bell', label: 'Notifications', badge: true, onPress: noop },
      { id: 'help', glyph: 'info', label: 'Help', href: '/help' },
    ]}
    actions={<Account />}
  />
);

export const TopBarCustomButtons: Story = {
  render: () => <Bar />,
};

const PhoneActions = () => (
  <>
    <G.IconButton source={BellGlyph} label="Search" variant="border" onPress={noop} />
    <G.IconButton source={BellGlyph} label="Language" variant="border" onPress={noop} />
    <G.Button variant="border" onPress={noop}>Đăng nhập</G.Button>
    <Account />
  </>
);

/** The end cluster at 390: two icon commands with no ground stand box against box; a text button and an avatar keep the step on both sides, loose or in a `Cluster`. Offset Pop draws an icon command as an outlined key, so there it keeps the step too. */
export const EndClusterAt390: Story = {
  render: () => (
    <div style={{ inlineSize: 390 }}>
      <G.TopBar position="static" brand={<G.Text>A</G.Text>} actions={<PhoneActions />} />
      <G.TopBar position="static" brand={<G.Text>A</G.Text>} actions={<G.Cluster gap="inline" wrap={false}><PhoneActions /></G.Cluster>} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const drawsKeys = canvasElement.querySelector('[data-grammar-family="offset-pop"]') !== null;
    const phone = window.matchMedia('(max-width: 47.999rem)').matches;
    const bars = await waitFor(() => {
      const found = [...canvasElement.querySelectorAll('.starci-core-top-bar-actions')];
      if (found.length !== 2) throw new Error('The bars have not drawn');
      return found;
    });
    for (const bar of bars) {
      const boxes = [...bar.querySelectorAll('.starci-core-icon-button, .starci-core-button, .starci-core-avatar')].map((part) => part.getBoundingClientRect());
      const steps = boxes.slice(1).map((box, index) => Math.round(box.left - (boxes[index]?.right ?? 0)));
      await expect(steps).toEqual([phone && !drawsKeys ? 0 : 8, 8, 8]);
    }
  },
};

const VIEWPORTS = {
  phone360: { name: 'Phone 360 x 740', styles: { width: '360px', height: '740px' }, type: 'mobile' },
  phone375: { name: 'Phone 375 x 812', styles: { width: '375px', height: '812px' }, type: 'mobile' },
  phone390: { name: 'Phone 390 x 844', styles: { width: '390px', height: '844px' }, type: 'mobile' },
} as const;

const at = (value: keyof typeof VIEWPORTS) => ({
  parameters: { viewport: { options: VIEWPORTS }, grammar: { bleed: true } },
  globals: { viewport: { value, isRotated: false } },
});

/* ---------------------------------------------------------------- the ghost "more" a bar keeps */

/** A bar's "..." beside the bell: a ghost icon button at the one control size, never a ring (unchanged, here so the bar stories read as a set). */
export const BarGhostMore375: Story = {
  name: 'TopBar: ghost icon actions (375)',
  ...at('phone375'),
  render: () => (
    <G.TopBar
      position="static"
      brand={<G.Text isStrong>NIVO</G.Text>}
      actions={<G.Cluster gap="inline" align="center" wrap={false}><G.IconButton source={EllipsisGlyph} label="Thêm thao tác" variant="border" /><G.IconButton source={BellGlyph} label="Thông báo" variant="border" /></G.Cluster>}
    />
  ),
};
