import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import * as G from '../common/index.js';
import { BellGlyph, BookGlyph, ChartGlyph, GroupGlyph, HomeGlyph, MenuGlyph, MemoryRouterRoot, SettingsGlyph, StarGlyph, UserGlyph } from './fixtures.js';

/**
 * THE BOTTOM NAV (0.46.0). The compact width's bar of the places used every day, in `WorkspaceShell` `compactNavigation`: a glyph, its name and an optional count each, one current
 * (`aria-current="page"`), and a last place, "more", that opens a bottom sheet of the rest. The shell shows it below 48rem and names the landmark (`compactNavigationLabel`); above
 * it the navigation is the sidebar and the bar is not drawn. The bar keeps the device's bottom safe area. Evidence: NIVO console shell canvas (`01-shell-app.html`, the five
 * places and the sheet of the rest at 390).
 */
const meta: Meta = { title: 'Compositions/Bottom nav (0.46.0)', parameters: { layout: 'fullscreen', grammar: { bleed: true } } };
export default meta;
type Story = StoryObj;

const REST: ReadonlyArray<G.SidebarItem> = [
  { id: 'customers', label: 'Customers', source: GroupGlyph },
  { id: 'inputs', label: 'Inputs', source: BookGlyph },
  { id: 'knowledge', label: 'Knowledge', source: StarGlyph },
  { id: 'connections', label: 'Connections', source: SettingsGlyph, badge: 1, badgeTone: 'warning', badgeLabel: '1 connection needs attention' },
  { id: 'team', label: 'Team', source: UserGlyph },
  { id: 'billing', label: 'Credits and plan', source: ChartGlyph },
];

const PLACES: ReadonlyArray<G.BottomNavItem> = [
  { id: 'office', label: 'Office', source: BellGlyph, badge: 4, badgeTone: 'danger', badgeLabel: '4 waiting for you' },
  { id: 'overview', label: 'Overview', source: HomeGlyph },
  { id: 'flow', label: 'Work flow', source: ChartGlyph },
  { id: 'duties', label: 'Duties', source: UserGlyph, badge: 3 },
];

const SIDEBAR_GROUPS: ReadonlyArray<G.SidebarGroup> = [{ id: 'all', items: [...PLACES.map(({ id, label, source }) => ({ id, label, source })), ...REST] }];

const Shell = ({ links = false }: { readonly links?: boolean }) => {
  const [selected, setSelected] = useState('overview');
  const items = links ? PLACES.map((place) => ({ ...place, href: `/${place.id}` })) : PLACES;
  const more: G.BottomNavMore = { label: 'More', source: MenuGlyph, closeLabel: 'Close', items: links ? REST.map((item) => ({ ...item, href: `/${item.id}` })) : REST };
  return (
    <G.WorkspaceShell
      viewport="fixed"
      navigation={<G.Sidebar label="Workspace" groups={SIDEBAR_GROUPS} selectedKey={selected} onAction={setSelected} />}
      navigationLabel="Workspace navigation"
      navigationVisibility="wide"
      primaryLabel="Workspace content"
      primary={<G.Page header={{ title: 'Overview', description: `Current place: ${selected}` }}><G.Text>Below 48rem the places stand at the foot of the screen.</G.Text></G.Page>}
      compactNavigation={<G.BottomNav items={items} more={more} selectedKey={selected} onAction={setSelected} />}
      compactNavigationLabel="Workspace places"
    />
  );
};

/** At 390: five places, the count on Office danger and on Duties neutral, Overview current; "More" opens the sheet of the rest and a chosen place closes it and becomes current. */
export const Phone: Story = {
  parameters: { viewport: { defaultViewport: 'mobile1' } },
  render: () => <Shell />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const bar = await page.findByRole('navigation', { name: 'Workspace places' });
    const scope = within(bar);

    await userEvent.click(scope.getByRole('button', { name: 'More' }));
    const sheet = await page.findByRole('dialog', { name: 'More' });
    const rest = within(sheet);
    await userEvent.click(rest.getByRole('option', { name: 'Customers' }));
  },
};

/** The sheet of the rest, open: the same sidebar rows as the navigation drawer, a count with its tone. */
export const MoreSheet: Story = {
  parameters: { viewport: { defaultViewport: 'mobile1' } },
  render: () => <Shell />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole('button', { name: 'More' }));
    await page.findByRole('dialog', { name: 'More' });
  },
};

/** Places that are links: the app root's router opens them; the current one carries `aria-current="page"`. */
export const Links: Story = {
  parameters: { viewport: { defaultViewport: 'mobile1' } },
  render: (_, { globals }) => <MemoryRouterRoot globals={globals}><Shell links /></MemoryRouterRoot>,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const bar = await page.findByRole('navigation', { name: 'Workspace places' });
    const flow = within(bar).getByRole('link', { name: 'Work flow' });
    await userEvent.click(flow);
  },
};

/** At 1440 the navigation is the sidebar and the bottom bar is not drawn (it is the compact width's). */
export const Wide: Story = {
  parameters: { viewport: { defaultViewport: 'desktop' } },
  render: () => <Shell />,
};

/** The sheet of the rest under group headings (`more.groups`): each group's `label` heads its rows, in both families; flat `more.items` still works. */
export const MoreSheetGroups: Story = {
  parameters: { viewport: { defaultViewport: 'mobile1' } },
  render: () => {
    const [selected, setSelected] = useState('overview');
    const more: G.BottomNavMore = {
      label: 'More',
      source: MenuGlyph,
      closeLabel: 'Close',
      groups: [
        { id: 'run', label: 'Operate', items: REST.slice(0, 3) },
        { id: 'setup', label: 'Set up', items: REST.slice(3) },
      ],
    };
    return (
      <G.WorkspaceShell
        viewport="fixed"
        navigation={<G.Sidebar label="Workspace" groups={SIDEBAR_GROUPS} selectedKey={selected} onAction={setSelected} />}
        navigationLabel="Workspace navigation"
        navigationVisibility="wide"
        primaryLabel="Workspace content"
        primary={<G.Page header={{ title: 'Overview' }}><G.Text>Below 48rem the places stand at the foot of the screen.</G.Text></G.Page>}
        compactNavigation={<G.BottomNav items={PLACES} more={more} selectedKey={selected} onAction={setSelected} />}
        compactNavigationLabel="Workspace places"
      />
    );
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole('button', { name: 'More' }));
    await page.findByRole('dialog', { name: 'More' });
  },
};

const PANE_AREAS = { base: ['main'], medium: ['list main'] } as const;
const PANE_COLUMNS = { base: ['fill'], medium: ['standard', 'fill'] } as const;

/** A phone page whose one pane runs from the page head to the bottom bar. */
const PaneShell = ({ header, lines = 0, area = 'main' }: { readonly header: NonNullable<G.PageProps['header']>; readonly lines?: number; readonly area?: 'main' | 'list' }) => (
  <G.WorkspaceShell
    viewport="fixed"
    align="stretch"
    header={<G.TopBar position="static" brand={<G.IdentityLockup title="Hoa Mộc Spa" />} />}
    headerLandmark="slot"
    primaryLabel="Workspace content"
    primary={
      <G.Page chrome="panes" header={header}>
        <G.PaneGrid label="Studio" areas={{ ...PANE_AREAS, base: [area] }} columns={PANE_COLUMNS}>
          <G.Pane area="list" content="full" label="List"><G.PaneSection><G.Text>One session</G.Text></G.PaneSection></G.Pane>
          <G.Pane area="main" content="full" label="Studio">
            <G.PaneSection grow>
              {lines === 0
                ? <G.EmptyNotice message="Kết nối AI để bắt đầu" description="Studio cần một AI để làm việc cùng bạn." />
                : <G.Stack gap="row">{Array.from({ length: lines }, (_, line) => <G.Text key={line}>{`Dòng ${String(line + 1)}`}</G.Text>)}</G.Stack>}
            </G.PaneSection>
          </G.Pane>
        </G.PaneGrid>
      </G.Page>
    }
    compactNavigation={<G.BottomNav items={PLACES} selectedKey="overview" onAction={() => undefined} />}
    compactNavigationLabel="Workspace places"
  />
);

/** Where the bar starts: its slot's top (in Offset Pop the sticker's rise above the line is part of it). */
const barTop = (bar: Element) => bar.getBoundingClientRect().top;

const measurePane = (canvasElement: HTMLElement, area = 'main') => {
  const shell = canvasElement.querySelector<HTMLElement>('.starci-core-workspace-shell');
  const bar = shell?.querySelector<HTMLElement>('.starci-core-workspace-shell-compact-navigation');
  const primary = shell?.querySelector<HTMLElement>('.starci-core-workspace-shell-primary');
  const pane = shell?.querySelector<HTMLElement>(`.starci-core-pane[data-grammar-pane-area="${area}"]`);
  const band = shell?.querySelector<HTMLElement>('.starci-core-page-trail, .starci-core-page-header');
  if (shell == null || bar == null || primary == null || pane == null || band == null) throw new Error('the shell is not drawn');
  return { bar, primary, pane, band, isCore: shell.closest('[data-grammar-family]')?.getAttribute('data-grammar-family') === 'core' };
};

/** The pane ends exactly where the bar starts; Core draws no line above the white pane and one hairline between it and the white bar, Offset Pop its ink line under the band; its pane ends where the sticker's rise starts, on the one white ground. */
const paneMeetsBar: Story['play'] = async ({ canvasElement }) => {
  await waitFor(() => {
    const { bar, primary, pane, band, isCore } = measurePane(canvasElement);
    void expect(Math.abs(pane.getBoundingClientRect().bottom - barTop(bar))).toBeLessThanOrEqual(1);
    void expect(Math.abs(pane.getBoundingClientRect().top - band.getBoundingClientRect().bottom)).toBeLessThanOrEqual(1);
    void expect(primary.scrollHeight - primary.clientHeight).toBeLessThanOrEqual(1);
    void expect(getComputedStyle(band).borderBlockEndWidth).toBe(isCore ? '0px' : '2px');
    void expect(getComputedStyle(bar).borderBlockStartWidth).toBe(isCore ? '1px' : '0px');
  });
};

export const PaneMeetsBarTrail: Story = { render: () => <PaneShell header={{ breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'home', label: 'Hoa Mộc Spa', href: '#' }, { id: 'studio', label: 'Studio' }] } }} />, play: paneMeetsBar };

export const PaneMeetsBarTallHead: Story = {
  render: () => <PaneShell header={{ breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'home', label: 'Hoa Mộc Spa', href: '#' }, { id: 'code', label: 'Mã nguồn' }] }, title: 'Mã nguồn', description: 'Viết tự động hoá, bước và loại dữ liệu của không gian làm việc bằng mã. Lưu, dựng gói rồi triển khai.', tabs: { label: 'Phần', items: [{ id: 'a', label: 'Tệp' }, { id: 'b', label: 'Lịch sử' }], selectedKey: 'a', onSelect: () => undefined } }} />,
  play: paneMeetsBar,
};

/** Long content grows the pane and the page scrolls once; at the end the last line keeps its step inside the white, which still ends on the bar. */
export const PaneMeetsBarLongContent: Story = {
  render: () => <PaneShell lines={60} header={{ breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'home', label: 'Hoa Mộc Spa', href: '#' }, { id: 'studio', label: 'Studio' }] } }} />,
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const { bar, primary, pane } = measurePane(canvasElement);
      void expect(primary.scrollHeight).toBeGreaterThan(primary.clientHeight);
      primary.scrollTo({ top: primary.scrollHeight, behavior: 'instant' });
      const end = pane.getBoundingClientRect().bottom;
      const last = [...pane.querySelectorAll('[data-component="Text"]')].at(-1)?.getBoundingClientRect().bottom ?? end;
      void expect(Math.abs(end - barTop(bar))).toBeLessThanOrEqual(1);
      void expect(end - last).toBeGreaterThanOrEqual(12);
      void expect(pane.scrollHeight - pane.clientHeight).toBeLessThanOrEqual(1);
    });
  },
};

/** A grey pane on the white bar: the change of ground is the edge, so Core draws no hairline. */
export const GreyPaneNoBarLine: Story = {
  render: () => <PaneShell area="list" header={{ breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'home', label: 'Hoa Mộc Spa', href: '#' }, { id: 'studio', label: 'Studio' }] } }} />,
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const { bar, pane } = measurePane(canvasElement, 'list');
      void expect(Math.abs(pane.getBoundingClientRect().bottom - barTop(bar))).toBeLessThanOrEqual(1);
      void expect(getComputedStyle(bar).borderBlockStartWidth).toBe('0px');
    });
  },
};

const DAILY: ReadonlyArray<G.BottomNavItem> = [
  { id: 'office', label: 'Office', source: BellGlyph, badge: 4, badgeTone: 'danger', badgeLabel: '4 việc chờ bạn' },
  { id: 'overview', label: 'Tổng quan', source: HomeGlyph },
  { id: 'flow', label: 'Luồng việc', source: ChartGlyph },
  { id: 'customers', label: 'Khách hàng', source: GroupGlyph, badge: 3 },
  { id: 'knowledge', label: 'Kiến thức', source: BookGlyph },
];

/** Five daily places (run it at 390 and 360): Core's white 64 bar, a 22 glyph over a one-line name, a pill behind the current glyph alone. Offset Pop's 70 bar under a 3px ink line, the current place a sticker standing out above it, never clipped. */
export const FivePlaces: Story = {
  render: () => (
    <G.WorkspaceShell
      viewport="fixed"
      align="stretch"
      primaryLabel="Workspace content"
      primary={<G.Page header={{ title: 'Khách hàng' }}><G.SurfaceCard label="Hôm nay"><G.Text>Gửi nhắc thanh toán cho 4 đơn quá hạn.</G.Text></G.SurfaceCard></G.Page>}
      compactNavigation={<G.BottomNav items={DAILY} selectedKey="customers" onAction={() => undefined} />}
      compactNavigationLabel="Workspace places"
    />
  ),
  play: async ({ canvasElement }) => {
    const bar = canvasElement.querySelector<HTMLElement>('.starci-core-workspace-shell-compact-navigation');
    const current = bar?.querySelector<HTMLElement>('[aria-current="page"]');
    if (bar == null || current == null) throw new Error('the bar is not drawn');
    const style = (selector: string, host: Element = current) => {
      const part = host.querySelector(selector);
      if (part === null) throw new Error(`no ${selector}`);
      return { box: part.getBoundingClientRect(), css: getComputedStyle(part) };
    };
    await expect(Math.round(bar.getBoundingClientRect().bottom)).toBe(window.innerHeight);
    const isCore = bar.closest('[data-grammar-family]')?.getAttribute('data-grammar-family') === 'core';
    if (!isCore) {
      // the slot is the 70 bar and the sticker's 20 rise above its line; the page keeps that rise at its end
      const band = style('.starci-core-bottom-nav', bar);
      const tile = style('.starci-core-bottom-nav-glyph');
      // a heavy name longer than its place takes a second line and the bar grows by it; names never touch
      const names = [...bar.querySelectorAll('.starci-core-bottom-nav-label')].map((name) => name.getBoundingClientRect());
      if (names.every((name) => name.height === 16)) await expect(Math.round(band.box.height)).toBe(70);
      else await expect(Math.max(...names.map((name) => name.height))).toBe(32);
      for (const [index, name] of names.entries()) if (index > 0) await expect(name.left).toBeGreaterThanOrEqual((names[index - 1]?.right ?? 0) - 1);
      await expect(band.css.borderBlockStartWidth).toBe('3px');
      await expect(tile.css.width).toBe('56px');
      await expect(tile.css.height).toBe('52px');
      await expect(tile.box.top).toBeLessThan(band.box.top - 8);
      await expect(tile.box.top).toBeGreaterThanOrEqual(bar.getBoundingClientRect().top - 1);
      await expect(document.elementFromPoint(tile.box.left + tile.box.width / 2, tile.box.top + 6)?.closest('.starci-core-bottom-nav-glyph')).not.toBeNull();
      await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
      await expect(tile.box.bottom).toBeLessThanOrEqual(style('.starci-core-bottom-nav-label').box.top + 4);
      await expect(style('.starci-core-bottom-nav-label').css.fontWeight).toBe('800');
      const primary = canvasElement.querySelector('.starci-core-workspace-shell-primary');
      await expect(primary === null ? '' : getComputedStyle(primary).paddingBlockEnd).toBe('20px');
      for (const place of bar.querySelectorAll('.starci-core-bottom-nav-item:not([data-grammar-current="true"])')) {
        await expect(style('.starci-core-icon', place).box.width).toBe(26);
        await expect(style('.starci-core-bottom-nav-label', place).box.height).toBe(16);
      }
      return;
    }
    await expect(Math.round(bar.getBoundingClientRect().height)).toBe(64);
    await expect(getComputedStyle(bar).borderBlockStartWidth).toBe('0px');
    const places = [...bar.querySelectorAll<HTMLElement>('.starci-core-bottom-nav-item')];
    await expect(places).toHaveLength(5);
    for (const place of places) {
      const label = place.querySelector<HTMLElement>('.starci-core-bottom-nav-label');
      if (label === null) throw new Error('a place without its name');
      await expect(style('.starci-core-icon', place).box.width).toBe(22);
      await expect(label.getBoundingClientRect().height).toBe(16);
      await expect(place.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
      await expect(place.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
    }
    const pill = style('.starci-core-bottom-nav-glyph');
    const name = style('.starci-core-bottom-nav-label');
    await expect(getComputedStyle(current).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    await expect(pill.css.backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
    await expect(pill.box.bottom).toBeLessThanOrEqual(name.box.top);
    await expect(Number(name.css.fontWeight)).toBeGreaterThanOrEqual(600);
    await expect(style('.starci-core-icon').css.strokeWidth).toBe('2px');
  },
};

export const FivePlacesDark: Story = { ...FivePlaces, globals: { grammarTheme: 'dark' } };

const barToasts = G.createToastQueue();

const ActionsShell = ({ viewport }: { readonly viewport: 'fixed' | 'flow' }) => (
  <G.WorkspaceShell
    viewport={viewport}
    align="stretch"
    primaryLabel="Workspace content"
    primary={(
      <G.Page header={{ title: 'Thiết lập' }}>
        <G.Stack gap="row">{Array.from({ length: 50 }, (_, line) => <G.Text key={line}>{`Dòng ${String(line + 1)}`}</G.Text>)}</G.Stack>
        <G.PinnedActionBar label="Hoàn tất"><G.Button variant="primary" width="fill">Hoàn tất thiết lập</G.Button></G.PinnedActionBar>
      </G.Page>
    )}
    compactNavigation={<G.BottomNav items={DAILY} selectedKey="overview" onAction={() => undefined} />}
    compactNavigationLabel="Workspace places"
  />
);

/** The action bar's ground runs down to the bar, and its command stays clear of the bar's slot (the sticker's rise in Offset Pop). */
const actionsStandOnBar: Story['play'] = async ({ canvasElement }) => {
  const slot = canvasElement.querySelector('.starci-core-workspace-shell-compact-navigation');
  const bar = slot?.querySelector('.starci-core-bottom-nav');
  const actions = canvasElement.querySelector('.starci-core-pinned-action-bar');
  const command = actions?.querySelector('[data-component="Button"]');
  if (slot == null || bar == null || actions === null || command == null) throw new Error('the bars are not drawn');
  await expect(Math.abs(actions.getBoundingClientRect().bottom - bar.getBoundingClientRect().top)).toBeLessThanOrEqual(1);
  await expect(command.getBoundingClientRect().bottom).toBeLessThanOrEqual(slot.getBoundingClientRect().top);
};

/** Where the window scrolls, both bars are pinned to its foot: the action bar stands on the navigation, never under it. */
export const PinnedActionsOverBar: Story = { render: () => <ActionsShell viewport="flow" />, play: actionsStandOnBar };

export const PinnedActionsOverBarFixed: Story = { render: () => <ActionsShell viewport="fixed" />, play: actionsStandOnBar };

/** A toast at the bottom stands over the bar, its places still in reach. */
export const ToastOverBar: Story = {
  render: () => <><Shell /><G.Toaster queue={barToasts} label="Thông báo" dismissLabel="Đóng" placement="bottom" /></>,
  play: async ({ canvasElement }) => {
    barToasts.clear();
    barToasts.add({ title: 'Đã lưu thay đổi', tone: 'affirmative' });
    await waitFor(() => {
      const toast = canvasElement.ownerDocument.querySelector('.starci-core-toast');
      const bar = canvasElement.querySelector('.starci-core-workspace-shell-compact-navigation');
      if (toast === null || bar === null) throw new Error('no toast over the bar');
      void expect(toast.getBoundingClientRect().bottom).toBeLessThanOrEqual(bar.getBoundingClientRect().top);
    });
  },
};

/** Going to another place: Offset Pop's sticker springs up there once and leaves the old place; the bar's height does not move in either family. */
export const PlaceChanges: Story = {
  render: () => <Shell />,
  play: async ({ canvasElement }) => {
    const bar = canvasElement.querySelector<HTMLElement>('.starci-core-workspace-shell-compact-navigation');
    if (bar === null) throw new Error('the bar is not drawn');
    const before = bar.getBoundingClientRect().height;
    const flow = within(bar).getByRole('button', { name: 'Work flow' });
    const glyph = flow.querySelector('.starci-core-bottom-nav-glyph');
    if (glyph === null) throw new Error('a place without its glyph');
    await userEvent.click(flow);
    await waitFor(() => { void expect(flow.getAttribute('aria-current')).toBe('page'); });
    await expect(bar.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    await expect(bar.getBoundingClientRect().height).toBe(before);
    if (bar.closest('[data-grammar-family]')?.getAttribute('data-grammar-family') === 'core') return;
    await waitFor(() => { void expect(getComputedStyle(glyph).translate).toBe('0px -14px'); });
    await expect(getComputedStyle(glyph).rotate).toBe('-5deg');
    await expect(getComputedStyle(glyph).transitionProperty).toContain('translate');
  },
};

const placeOf = (canvasElement: HTMLElement, name: RegExp) => {
  const place = within(canvasElement).getByRole('button', { name });
  const glyph = place.querySelector<HTMLElement>('.starci-core-bottom-nav-glyph');
  if (glyph === null) throw new Error('a place without its glyph');
  return { place, glyph, isCore: place.closest('[data-grammar-family]')?.getAttribute('data-grammar-family') === 'core' };
};

/** Pressed and held: Core fills the pill (a darker one on the current place); Offset Pop pushes the glyph down and the sticker onto its shadow. Let go, it stands again. */
export const PressFeedback: Story = {
  render: () => <Shell />,
  play: async ({ canvasElement }) => {
    const user = userEvent.setup();
    for (const name of [/^Work flow/, /^Overview/]) {
      const { place, glyph, isCore } = placeOf(canvasElement, name);
      const rest = { ground: getComputedStyle(glyph).backgroundColor, translate: getComputedStyle(glyph).translate, shadow: getComputedStyle(glyph).boxShadow };
      await user.pointer({ keys: '[MouseLeft>]', target: place });
      await waitFor(() => {
        void expect(place.getAttribute('data-pressed')).toBe('true');
        if (isCore) void expect(getComputedStyle(glyph).backgroundColor).not.toBe(rest.ground);
        else void expect(getComputedStyle(glyph).translate).toBe(name.test('Overview') ? '3px -10px' : '0px 4px');
        if (!isCore && name.test('Overview')) void expect(getComputedStyle(glyph).boxShadow).toBe('none');
      });
      // let go outside the place: the press is given up and the place is as it was
      await user.pointer([{ target: canvasElement }, { keys: '[/MouseLeft]', target: canvasElement }]);
      await waitFor(() => {
        void expect(place.hasAttribute('data-pressed')).toBe(false);
        void expect(getComputedStyle(glyph).translate).toBe(rest.translate);
        void expect(getComputedStyle(glyph).boxShadow).toBe(rest.shadow);
      });
    }
  },
};

/** The keyboard's ring on the current place: whole, over what stands beside it. Offset Pop draws it round the sticker, which stands over the page's end. */
export const FocusRing: Story = {
  render: () => <Shell />,
  play: async ({ canvasElement }) => {
    const user = userEvent.setup();
    const { place, glyph, isCore } = placeOf(canvasElement, /^Overview/);
    const bar = canvasElement.querySelector('.starci-core-workspace-shell-compact-navigation');
    if (bar === null) throw new Error('the bar is not drawn');
    for (let step = 0; step < 12 && document.activeElement !== place; step += 1) await user.tab();
    await expect(document.activeElement).toBe(place);
    const ringed = isCore ? place : glyph;
    const ring = getComputedStyle(ringed);
    await expect(ring.outlineStyle).toBe('solid');
    await expect(Number.parseFloat(ring.outlineWidth)).toBeGreaterThanOrEqual(2);
    if (isCore) await expect(Number.parseFloat(ring.outlineOffset)).toBeLessThanOrEqual(0);
    else await expect(getComputedStyle(place).outlineStyle).toBe('none');
    // nothing between the ring and the shell clips it, and it stays inside the window
    for (let host = ringed.parentElement; host !== null && !host.matches('.starci-core-workspace-shell'); host = host.parentElement) await expect(getComputedStyle(host).overflow).toBe('visible');
    const reach = isCore ? 0 : Number.parseFloat(ring.outlineWidth) + Number.parseFloat(ring.outlineOffset);
    const box = ringed.getBoundingClientRect();
    await expect(box.left - reach).toBeGreaterThanOrEqual(0);
    await expect(box.right + reach).toBeLessThanOrEqual(window.innerWidth);
    await expect(box.bottom + reach).toBeLessThanOrEqual(window.innerHeight);
  },
};

/** The place changes: with motion Offset Pop's sticker takes a beat to spring up; under reduced motion it stands there at once. Core moves nothing either way. */
export const ChangeMotion: Story = {
  render: () => <Shell />,
  play: async ({ canvasElement }) => {
    const isReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const { place, glyph, isCore } = placeOf(canvasElement, /^Work flow/);
    await userEvent.click(place);
    await waitFor(() => { void expect(place.getAttribute('aria-current')).toBe('page'); });
    const moving = glyph.getAnimations().filter((motion) => motion instanceof CSSTransition && ['translate', 'rotate'].includes(motion.transitionProperty));
    if (isCore || isReduced) await expect(moving).toHaveLength(0);
    else await expect(moving.length).toBeGreaterThan(0);
    if (!isCore && isReduced) await expect(getComputedStyle(glyph).translate).toBe('0px -14px');
    await waitFor(() => { void expect(glyph.getAnimations()).toHaveLength(0); });
    if (!isCore) await expect(getComputedStyle(glyph).translate).toBe('0px -14px');
  },
};

/** The connected bar of an app that hides it while a chat room is open. */
const NoBar = () => null;

/** An open chat room: the bar draws no places, so it draws nothing and takes no room, and the composer stands at the foot of the screen with the safe area. */
export const EmptyBarInRoom: Story = {
  render: () => (
    <G.WorkspaceShell
      viewport="fixed"
      align="stretch"
      primaryLabel="Workspace content"
      primary={(
        <G.Page chrome="panes" header={{ breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'home', label: 'Hoa Mộc Spa', href: '#' }, { id: 'office', label: 'Office' }] } }}>
          <G.PaneGrid label="Office" areas={['room']} columns={['fill']}>
            <G.Pane area="room" content="chat">
              <G.ChatFrame label="Phòng chung" header={<G.PaneHeader title="Phòng chung" />} footer={<G.Textarea label="Tin nhắn" isLabelHidden placeholder="Nhắn cho cả phòng" send={{ label: 'Gửi', onPress: () => undefined }} />}>
                <G.MessageBubble author="Lan" meta="09:10" avatar={<G.Avatar name="Lan" size="md" />} body="Chào cả nhà" />
              </G.ChatFrame>
            </G.Pane>
          </G.PaneGrid>
        </G.Page>
      )}
      compactNavigation={<NoBar />}
      compactNavigationLabel="Workspace places"
    />
  ),
  play: async ({ canvasElement }) => {
    const bar = canvasElement.querySelector('.starci-core-workspace-shell-compact-navigation');
    const foot = canvasElement.querySelector('.starci-core-chat-frame-footer');
    if (bar === null || foot === null) throw new Error('no bar slot or no composer');
    const probe = document.createElement('div');
    probe.style.paddingBottom = 'env(safe-area-inset-bottom, 0px)';
    document.body.append(probe);
    const safe = Number.parseFloat(getComputedStyle(probe).paddingBottom);
    probe.remove();
    await waitFor(() => {
      void expect(getComputedStyle(bar).display).toBe('none');
      void expect(Math.abs(foot.getBoundingClientRect().bottom - window.innerHeight)).toBeLessThanOrEqual(1);
      void expect(Number.parseFloat(getComputedStyle(foot).paddingBlockEnd)).toBeGreaterThanOrEqual(safe + 8);
      void expect(document.documentElement.scrollHeight).toBeLessThanOrEqual(window.innerHeight);
    });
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

/* ---------------------------------------------------------------- 5. BottomNav labels fit */

const PHONE_PLACES: ReadonlyArray<G.BottomNavItem> = [
  { id: 'office', label: 'Office', source: BellGlyph, badge: 2, badgeTone: 'danger', badgeLabel: '2 việc chờ bạn' },
  { id: 'overview', label: 'Tổng quan', source: HomeGlyph },
  { id: 'flows', label: 'Luồng việc', source: ChartGlyph },
  { id: 'customers', label: 'Khách hàng', source: GroupGlyph },
];

const MORE: G.BottomNavMore = {
  label: 'Kiến thức',
  source: BookGlyph,
  closeLabel: 'Đóng',
  items: [
    { id: 'knowledge', label: 'Kiến thức', source: BookGlyph },
    { id: 'settings', label: 'Cài đặt', source: SettingsGlyph },
    { id: 'team', label: 'Đội ngũ', source: UserGlyph },
  ],
};

/** "Khách hàng" current (semibold, its ground drawn): the five labels fit on one line at 375; a long label takes a second line instead of an ellipsis. */
const PhoneShell = ({ long = false }: { readonly long?: boolean }) => {
  const [selected, setSelected] = useState('customers');
  const places = long ? PHONE_PLACES.map((place) => (place.id === 'flows' ? { ...place, label: 'Luồng việc tự động' } : place)) : PHONE_PLACES;
  return (
    <G.WorkspaceShell
      viewport="fixed"
      primaryLabel="Nội dung"
      primary={<G.Page header={{ title: 'Khách hàng' }}><G.Text>Thanh dưới cùng là các chỗ dùng hằng ngày.</G.Text></G.Page>}
      compactNavigation={<G.BottomNav items={places} more={MORE} selectedKey={selected} onAction={setSelected} />}
      compactNavigationLabel="Các chỗ trong workspace"
    />
  );
};

export const BottomNav375: Story = { name: 'BottomNav: the labels fit (375)', ...at('phone375'), render: () => <PhoneShell /> };

export const BottomNav360Long: Story = { name: 'BottomNav: a long label takes two lines (360)', ...at('phone360'), render: () => <PhoneShell long /> };

/* Both modes at 390. */
const PHONE390 = {
  parameters: { viewport: { options: { phone390: { name: 'Phone 390 x 844', styles: { width: '390px', height: '844px' }, type: 'mobile' } } } },
  globals: { viewport: { value: 'phone390', isRotated: false } },
} as const;

/** A flow shell under a page shorter than the screen: the bar still stands at the foot. */
const ShortFlowPage = () => (
  <G.WorkspaceShell
    viewport="flow"
    primaryLabel="Workspace content"
    primary={<G.Page header={{ title: 'Overview' }}><G.Text>One line of page.</G.Text></G.Page>}
    compactNavigation={<G.BottomNav items={PLACES} selectedKey="overview" onAction={() => undefined} />}
    compactNavigationLabel="Workspace places"
  />
);
export const ShortPageFootLight: Story = {
  parameters: { ...PHONE390.parameters, grammar: { bleed: true } },
  globals: { ...PHONE390.globals, grammarTheme: 'light' },
  render: () => <ShortFlowPage />,
};
export const ShortPageFootDark: Story = {
  parameters: { ...PHONE390.parameters, grammar: { bleed: true } },
  globals: { ...PHONE390.globals, grammarTheme: 'dark' },
  render: () => <ShortFlowPage />,
};
