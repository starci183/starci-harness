import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, waitFor } from 'storybook/test';
import * as G from '../common/index.js';
import { LoadingScope } from '../core/regionScope.js';

/** On a phone a tab track fills its row and its tabs share it equally; on a wide screen it hugs its labels. */
const meta: Meta = { title: 'Navigation & Data/Tabs fill a phone', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const PAGES: ReadonlyArray<G.TabItem> = [
  { id: 'overview', label: 'Tổng quan' },
  { id: 'build', label: 'Build' },
  { id: 'use', label: 'Xài' },
  { id: 'docs', label: 'Docs' },
];
const MANY: ReadonlyArray<G.TabItem> = [...PAGES, { id: 'members', label: 'Thành viên và lời mời' }, { id: 'settings', label: 'Cài đặt kênh' }];
const PRESETS: ReadonlyArray<G.TabItem> = [
  { id: 'all', label: 'Tất cả', count: 12 },
  { id: 'mine', label: 'Của tôi', count: 3 },
  { id: 'late', label: 'Quá hạn', count: 1 },
];

const Strip = ({ name, items, ...rest }: { readonly name: string; readonly items: ReadonlyArray<G.TabItem> } & Partial<Omit<G.SecondaryTabsProps, 'items'>>) => {
  const [key, setKey] = useState(items[2]?.id ?? 'use');
  return <div data-strip={name}><G.Tabs label={name} selectedKey={key} onSelect={setKey} items={items} {...rest} /></div>;
};

const Scene = () => (
  <G.Stack gap="section">
    <Strip name="fits" items={PAGES} />
    <Strip name="overflows" items={MANY} />
    <Strip name="menu" items={PAGES} overflowLabel="Thêm" />
    <Strip name="folded" items={MANY} overflowLabel="Thêm" />
    <Strip name="pill" items={PRESETS} kind="filter" shape="pill" />
    <Strip name="end" items={PAGES.slice(1)} end={<G.Button variant="border">Tạo</G.Button>} />
    <div data-strip="toolbar"><G.PageToolbar label="toolbar" tabs={{ label: 'toolbar', items: PAGES.slice(1), selectedKey: 'use', onSelect: () => undefined }} actions={<G.Button variant="border">Tạo</G.Button>} /></div>
    <div data-strip="lone"><G.PageToolbar label="lone" tabs={{ label: 'lone', items: PAGES, selectedKey: 'use', onSelect: () => undefined }} /></div>
    <LoadingScope isLoading><div data-strip="loading"><G.Tabs label="loading" selectedKey="use" onSelect={() => undefined} items={PAGES} /></div></LoadingScope>
  </G.Stack>
);

const TRACK = '.starci-horizontal-scroll-frame, [data-grammar-tabs-track], .starci-core-tabs > .tabs__list';

export const EqualTabs: Story = {
  render: () => <Scene />,
  play: async ({ canvasElement }) => {
    const strip = (name: string) => {
      const host = canvasElement.querySelector(`[data-strip="${name}"]`) as HTMLElement;
      const track = host.querySelector(TRACK) as HTMLElement;
      return { host: host.getBoundingClientRect().width, track: track.getBoundingClientRect().width, tabs: [...host.querySelectorAll<HTMLElement>("[role='tab']")] };
    };
    const widths = (name: string) => strip(name).tabs.map((tab) => tab.getBoundingClientRect().width);
    const spread = (name: string) => Math.max(...widths(name)) - Math.min(...widths(name));
    const isPhone = window.innerWidth < 768;
    // Offset Pop's underline strip is words on a line, not a track: only its pill strip shares the row.
    const isTrack = canvasElement.querySelector('[data-grammar-family="core"]') !== null || canvasElement.closest('[data-grammar-family="core"]') !== null;
    await waitFor(() => expect(strip('fits').tabs.length).toBe(4));
    await document.fonts.ready;
    const filling = isTrack ? ['fits', 'menu', 'lone', 'loading', 'pill'] : ['pill'];
    for (const name of filling) {
      if (isPhone) {
        await waitFor(() => expect(strip(name).track, `${name} fills`).toBeGreaterThan(strip(name).host - 2));
        await expect(spread(name), `${name} equal`).toBeLessThan(name === 'pill' ? 40 : 2);
      } else {
        await waitFor(() => expect(strip(name).track, `${name} hugs`).toBeLessThan(strip(name).host / 2));
      }
    }
    // The loading twin is the ready strip's own width.
    await expect(Math.abs(strip('loading').track - strip('fits').track)).toBeLessThan(1.5);
    // No word is ever cut: a label is as wide as its text, in the strips that scroll and fold too.
    for (const label of canvasElement.querySelectorAll<HTMLElement>('.starci-core-tab-label')) {
      const tab = label.closest("[role='tab']") as HTMLElement;
      await expect(tab.scrollWidth, label.textContent ?? '').toBeLessThanOrEqual(tab.clientWidth + 1);
      await expect(label.getClientRects().length).toBe(1);
    }
    if (isPhone) {
      const scroller = canvasElement.querySelector('[data-strip="overflows"] .tabs__list-container__scroller') as HTMLElement;
      await expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth + 1);
      await expect(canvasElement.querySelector('[data-strip="folded"] .starci-core-tabs-more')).not.toBeNull();
    }
    // Beside a command the strip hugs its tabs, and the command ends on the row's edge.
    // (A toolbar under 30rem takes its end to the next line, as before.)
    for (const name of isPhone ? ['end'] : ['end', 'toolbar']) {
      const host = canvasElement.querySelector(`[data-strip="${name}"]`) as HTMLElement;
      const command = host.querySelector('.starci-core-button') as HTMLElement;
      await expect(Math.abs(command.getBoundingClientRect().right - host.getBoundingClientRect().right), name).toBeLessThan(8);
      if (isTrack) await expect(strip(name).track, name).toBeLessThan(command.getBoundingClientRect().left - host.getBoundingClientRect().left);
    }
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};
