import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { BellGlyph, SettingsGlyph } from './fixtures.js';

/**
 * THE WORKSPACE NAME ON A PHONE. The bar holds a menu trigger, the workspace switcher, and up to three icon commands (one behind a menu, one with a count) before the
 * account. The commands draw no ground on the bar, so they stand box against box and the name keeps the room: a three-word name is whole at 390.
 */
const meta: Meta = { title: 'Navigation/Top bar switcher' };
export default meta;
type Story = StoryObj;

const noop = () => undefined;
const PAGE_ACTIONS = [{ id: 'import', label: 'Import' }, { id: 'export', label: 'Export' }];

export const NameKeepsItsRoom: Story = {
  render: () => (
    <G.TopBar
      position="static"
      density="compact"
      menu={{ icon: <G.Icon source={SettingsGlyph} usage="control" />, openLabel: 'More', closeLabel: 'Close', isOpen: false, onOpenChange: noop, visibility: 'compact', badge: 3, badgeTone: 'danger' }}
      brand={
        <G.Cluster gap="inline" wrap={false}>
          <G.DropdownMenu entries={PAGE_ACTIONS} trigger={<G.Button variant="border" endContent={<G.Icon source={SettingsGlyph} />}>Hoa Mộc Spa</G.Button>} />
        </G.Cluster>
      }
      actions={
        <G.Cluster gap="inline" wrap={false} justify="end">
          <div><G.IconButton glyph="search" label="Search" variant="border" onPress={noop} /></div>
          <span hidden data-grammar-overlay-anchor="CommandPalette" />
          <G.DropdownMenu placement="bottom end" entries={PAGE_ACTIONS} trigger={<G.IconButton glyph="more" label="Page commands" variant="border" />} />
          <G.IconButton source={BellGlyph} label="Notifications" variant="border" badge={2} badgeLabel="2 unread" onPress={noop} />
          <G.DropdownMenu placement="bottom end" entries={PAGE_ACTIONS} trigger={<G.Avatar size="md" name="Nguyễn An" seed="an" onPress={noop} />} />
        </G.Cluster>
      }
    />
  ),
  play: async ({ canvasElement }) => {
    const name = [...canvasElement.querySelectorAll<HTMLElement>('.starci-core-top-bar-brand [data-grammar-button-label]')][0];
    await expect(name?.textContent).toBe('Hoa Mộc Spa');
    // one step between any two commands, whatever hidden anchor stands between them: they stand box against box
    const boxes = [...canvasElement.querySelectorAll('.starci-core-top-bar-actions .starci-core-icon-button')].map((button) => button.getBoundingClientRect());
    const steps = boxes.slice(1).map((box, index) => Math.round(box.left - (boxes[index]?.right ?? 0)));
    await expect(new Set(steps).size).toBe(1);
    if (window.innerWidth >= 390) await expect((name?.scrollWidth ?? 1) - (name?.clientWidth ?? 0)).toBeLessThanOrEqual(0);
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};
