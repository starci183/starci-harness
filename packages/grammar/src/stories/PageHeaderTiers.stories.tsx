import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState, type ReactNode } from 'react';
import { expect, waitFor } from 'storybook/test';
import * as G from '../common/index.js';
import { BellGlyph } from './fixtures.js';

/**
 * THE HEADER TIERS (owner 2026-12-02): the sticky page header and where tabs stand by what they switch. Every word is NIVO's.
 * - `StickyNoTabs`: scroll the frame; the band stays, and its bottom hairline shows only once rows pass under it.
 * - `OneRow`: `tabs: [views]`, flush on the band's one line, edge to edge.
 * - `TwoRows` / `TwoRowsPhone` / `TwoRowsDark`: `tabs: [views, filter]`: compact filter tabs, `end` dropdowns, chips and "Xoá lọc", one closing hairline;
 *   at 390 `end`, the chips and the clear fold behind "Lọc" and its bottom sheet.
 * - `TwoRowsWithLead`: row 2's `lead` ("Phiên bản 3") on the tabs' row, split by a short divider.
 * - `ToolbarWithoutViews`: no views (NIVO /threads): the filter strip is a `PageToolbar` in `header.toolbar`.
 * - `SectionTabs`: tabs of one section (its filter row, the line section-wide, scrolling with the page) and the period pill at the end of its head.
 * - `SplitPanes`: each pane its own fixed head with different rows (one row on the list, two on the detail), the shared period in the page header.
 */
const meta: Meta = { title: 'Compositions/Page header tiers' };
export default meta;
type Story = StoryObj;

/** A frame that scrolls, the size of a short laptop window under the app bar. */
const Scroller = ({ children, width }: { readonly children: ReactNode; readonly width?: number }) => (
  <div style={{ height: 560, width: width ?? '100%', overflow: 'auto', border: '1px dashed var(--border)' }}>{children}</div>
);

const THREADS: readonly G.SectionRow[] = Array.from({ length: 24 }, (_, index) => ({
  id: `thread-${index}`,
  title: `Đơn hàng #${1040 + index}`,
  description: index % 3 === 0 ? 'Chờ duyệt · Người phụ trách: Thu Trang' : index % 3 === 1 ? 'Đang chạy · Agent' : 'Xong · Chưa giao',
}));

const Rows = ({ label }: { readonly label: string }) => (
  <G.Section kind="list" ariaLabel={label} items={THREADS} empty={<G.Text>Chưa có luồng việc nào</G.Text>} />
);

const PAGE_TABS: ReadonlyArray<G.TabItem> = [
  { id: 'graph', label: 'Sơ đồ' },
  { id: 'versions', label: 'Phiên bản' },
  { id: 'runs', label: 'Lượt chạy' },
  { id: 'doors', label: 'Cửa vào' },
];

const STATUS_TABS: ReadonlyArray<G.TabItem> = [
  { id: 'all', label: 'Tất cả', count: 24 },
  { id: 'approval', label: 'Chờ duyệt', count: 8, isAttention: true },
  { id: 'running', label: 'Đang chạy', count: 8 },
  { id: 'failed', label: 'Đang dừng', count: 0 },
  { id: 'done', label: 'Xong', count: 8 },
];

const OWNERS = [{ id: 'all', label: 'Phụ trách: Mọi người' }, { id: 'trang', label: 'Thu Trang' }, { id: 'agent', label: 'Agent' }];
const WORKFLOWS = [{ id: 'all', label: 'Loại việc: Mọi việc' }, { id: 'order', label: 'Đơn hàng' }, { id: 'refund', label: 'Hoàn tiền' }];

const ThreadsPage = ({ tabs, lead }: { readonly tabs: boolean; readonly lead?: string }) => {
  const [page, setPage] = useState('runs');
  const [status, setStatus] = useState('all');
  const [owner, setOwner] = useState<string | null>('trang');
  const [workflow, setWorkflow] = useState<string | null>('order');
  const chips = [
    ...(owner === null || owner === 'all' ? [] : [{ id: 'owner', label: OWNERS.find((item) => item.id === owner)?.label ?? '' }]),
    ...(workflow === null || workflow === 'all' ? [] : [{ id: 'workflow', label: WORKFLOWS.find((item) => item.id === workflow)?.label ?? '' }]),
  ];
  const clearAll = () => { setOwner('all'); setWorkflow('all'); };
  const end = (
    <>
      <G.Select label="Người phụ trách" isLabelHidden appearance="compact" options={OWNERS} value={owner} onValueChange={setOwner} />
      <G.Select label="Loại việc" isLabelHidden appearance="compact" options={WORKFLOWS} value={workflow} onValueChange={setWorkflow} />
    </>
  );
  const chipGroup: G.PageToolbarChips = {
    label: 'Bộ lọc đang dùng',
    items: chips,
    onRemove: (ids) => { if (ids.includes('owner')) setOwner('all'); if (ids.includes('workflow')) setWorkflow('all'); },
    removeLabel: (label) => `Bỏ lọc ${label}`,
  };
  const clear = chips.length === 0 ? {} : { clear: { label: 'Xoá lọc', onClear: clearAll } };
  const collapse = { label: 'Lọc', count: chips.length, closeLabel: 'Đóng' };
  const statusTabs = { label: 'Lọc theo trạng thái', items: STATUS_TABS, selectedKey: status, onSelect: setStatus };
  const views: G.ViewTabsRow = { label: 'Các mục của tự động hoá', items: PAGE_TABS, selectedKey: page, onSelect: setPage };
  const filter: G.FilterTabsRow = { kind: 'filter', ...statusTabs, ...(lead === undefined ? {} : { lead }), end, chips: chipGroup, ...clear, collapse };
  const common = {
    breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'flows', label: 'Tự động hoá', href: '#' }, { id: 'flow', label: 'Xử lý đơn hàng' }] },
    title: 'Luồng việc',
    description: 'Người phụ trách, việc kế tiếp và bằng chứng của từng luồng.',
    actions: <G.Button variant="primary">Thiết lập agent</G.Button>,
  };
  return (
    <G.Page
      header={tabs
        ? { ...common, tabs: [views, filter] }
        // No views on the page (NIVO /threads): the filter strip is a PageToolbar in the header's toolbar slot.
        : { ...common, toolbar: <G.PageToolbar label="Lọc theo trạng thái" tabs={statusTabs} filters={end} chips={chipGroup} {...clear} collapse={collapse} /> }}
    >
      <Rows label="Luồng việc" />
    </G.Page>
  );
};

/** No tabs: the band is sticky; scroll and its hairline appears only once rows pass under it (header 24 to the content at rest). */
export const StickyNoTabs: Story = {
  render: () => (
    <Scroller>
      <G.Page header={{ breadcrumbs: 'root', title: 'Luồng việc', description: 'Người phụ trách, việc kế tiếp và bằng chứng của từng luồng.', actions: <G.Button variant="primary">Thiết lập agent</G.Button> }}>
        <Rows label="Luồng việc" />
      </G.Page>
    </Scroller>
  ),
};

/** Level 1: the page tabs flush on the band's one line, which runs edge to edge; the body starts one tab line step under it. */
export const OneRow: Story = {
  render: () => {
    const Demo = () => {
      const [page, setPage] = useState('graph');
      return (
        <Scroller>
          <G.Page header={{ breadcrumbs: 'root', title: 'Xử lý đơn hàng', description: 'Các mục của tự động hoá.', tabs: [{ label: 'Các mục của tự động hoá', items: PAGE_TABS, selectedKey: page, onSelect: setPage }] }}>
            <Rows label="Lượt chạy" />
          </G.Page>
        </Scroller>
      );
    };
    return <Demo />;
  },
};

/** Level 1 and the toolbar: compact level-2 filter tabs, dropdowns pushed right, chips and "Xoá lọc"; the whole band stays while rows scroll. */
export const TwoRows: Story = { render: () => <Scroller><ThreadsPage tabs /></Scroller> };

/** The same at 390: the dropdowns, chips and clear fold behind one "Lọc" button with the count of active filters; the tabs stay on the row. */
export const TwoRowsPhone: Story = { render: () => <Scroller width={390}><ThreadsPage tabs /></Scroller> };

/** Level 2 with no level 1 (NIVO /threads): the toolbar 12 under the description, the list 8 under it, no dead band above the tabs. */
export const ToolbarWithoutViews: Story = { render: () => <Scroller><ThreadsPage tabs={false} /></Scroller> };

/** A label that adds information sits on the tabs' row, left of them, split by a short vertical divider; never stacked above the tabs. */
export const TwoRowsWithLead: Story = { render: () => <Scroller><ThreadsPage tabs lead="Phiên bản 3" /></Scroller> };

/** Dark: the band, the line and the toolbar on the dark surface. */
export const TwoRowsDark: Story = { globals: { grammarTheme: 'dark' }, render: () => <Scroller><ThreadsPage tabs /></Scroller> };

/** Tabs of ONE section of a multi-section page: 8 under the section title, the line section-wide, 12 to the content; the period pill ends the head. */
export const SectionTabs: Story = {
  render: () => {
    const Demo = () => {
      const [tab, setTab] = useState('needsYou');
      const [period, setPeriod] = useState('today');
      return (
        <Scroller>
          <G.Page header={{ breadcrumbs: 'root', title: 'Hộp thư', description: 'Khách nhắn tới và câu trả lời của NIVO.' }}>
            <G.Section
              title="Hội thoại"
              action={<G.Tabs appearance="primary" label="Khoảng thời gian" items={[{ id: 'today', label: 'Hôm nay' }, { id: 'week', label: 'Tuần này' }]} selectedKey={period} onSelect={setPeriod} />}
              filter={<G.Tabs kind="filter" label="Lọc hội thoại" items={[{ id: 'needsYou', label: 'Cần bạn', count: 3, isAttention: true }, { id: 'agent', label: 'NIVO đang lo', count: 12 }, { id: 'all', label: 'Tất cả', count: 15 }, { id: 'closed', label: 'Xong', count: 40 }]} selectedKey={tab} onSelect={setTab} />}
            >
              <Rows label="Hội thoại" />
            </G.Section>
            <G.Section title="Lượt chạy">
              <Rows label="Lượt chạy" />
            </G.Section>
          </G.Page>
        </Scroller>
      );
    };
    return <Demo />;
  },
};

/** Split panes: each pane its own fixed head (title, 8, tabs flush to the pane edges and the divider, 8, content); each pane body scrolls on its own. */
export const SplitPanes: Story = {
  render: () => {
    const Demo = () => {
      const [inbox, setInbox] = useState('needsYou');
      const [part, setPart] = useState('run');
      const [owner, setOwner] = useState<string | null>('all');
      const [status, setStatus] = useState('all');
      const [period, setPeriod] = useState<string | null>('week');
      return (
        <div style={{ height: 640 }}>
          <G.Page
            chrome="panes"
            // A filter that narrows BOTH panes (the period) is the page header's: its toolbar slot, sticky with the band.
            header={{ breadcrumbs: 'root', title: 'Hộp thư', toolbar: <G.PageToolbar label="Khoảng thời gian" filters={<G.Select label="Khoảng thời gian" isLabelHidden appearance="compact" options={[{ id: 'today', label: 'Hôm nay' }, { id: 'week', label: 'Tuần này' }]} value={period} onValueChange={setPeriod} />} /> }}
          >
            <G.PaneGrid label="Hộp thư" areas={['list main']} columns={['standard', 'fill']}>
              <G.Pane
                area="list"
                label="Hội thoại"
                scroll
                head={{ title: 'Hội thoại', tabs: [{ label: 'Lọc hội thoại', items: [{ id: 'needsYou', label: 'Cần bạn', count: 3, isAttention: true }, { id: 'agent', label: 'NIVO đang lo', count: 12 }, { id: 'all', label: 'Tất cả', count: 15 }], selectedKey: inbox, onSelect: setInbox }] }}
              >
                <G.PaneSection><Rows label="Hội thoại" /></G.PaneSection>
              </G.Pane>
              <G.Pane
                area="main"
                label="Đơn hàng #1040"
                scroll
                head={{
                  title: 'Đơn hàng #1040',
                  description: 'Khách: Thu Trang',
                  actions: <G.Button variant="border">Tiếp quản</G.Button>,
                  tabs: [
                    { label: 'Các phần của bước', items: [{ id: 'run', label: 'Lượt này' }, { id: 'settings', label: 'Thiết lập' }, { id: 'retry', label: 'Khi lỗi' }, { id: 'owners', label: 'Người phụ trách' }], selectedKey: part, onSelect: setPart },
                    { kind: 'filter', label: 'Lọc theo trạng thái', items: STATUS_TABS, selectedKey: status, onSelect: setStatus, end: <G.Select label="Người phụ trách" isLabelHidden appearance="compact" options={OWNERS} value={owner} onValueChange={setOwner} /> },
                  ],
                }}
              >
                <G.PaneSection><Rows label="Lượt chạy" /></G.PaneSection>
              </G.Pane>
            </G.PaneGrid>
          </G.Page>
        </div>
      );
    };
    return <Demo />;
  },
};

const LoneFilterPage = ({ views }: { readonly views: boolean }) => {
  const [page, setPage] = useState('graph');
  const [owner, setOwner] = useState<string | null>('trang');
  const toolbar = (
    <G.PageToolbar
      label="Bộ lọc"
      filters={<G.Select label="Người phụ trách" isLabelHidden appearance="compact" options={OWNERS} value={owner} onValueChange={setOwner} />}
      collapse={{ label: 'Lọc', count: 1, closeLabel: 'Đóng' }}
    />
  );
  const common = { breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'flows', label: 'Tự động hoá', href: '#' }, { id: 'flow', label: 'Chờ duyệt' }] }, title: 'Chờ duyệt', description: 'Mọi việc đang chờ một người.', toolbar };
  return (
    <G.Page header={views ? { ...common, tabs: [{ label: 'Các mục', items: PAGE_TABS, selectedKey: page, onSelect: setPage }] } : common}>
      <Rows label="Chờ duyệt" />
    </G.Page>
  );
};

/** A tall header (facts of several lines): the mark and the commands stand on the title's line, not at the header's middle. */
export const TallHeader: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <G.Page header={{
      breadcrumbs: 'root',
      title: 'Nhắc lịch hẹn cho khách',
      mark: <G.IconTile source={BellGlyph} size="head" />,
      status: <G.Badge state="done">Đang bật</G.Badge>,
      description: 'Trả lời tin nhắn và bình luận trên Trang',
      meta: <G.Stack gap="identity"><G.Text>Agent · Chăm sóc khách</G.Text><G.Text>Tài khoản · Trang Hoa Mộc Spa</G.Text><G.Text>Phụ trách · Lan Nguyễn</G.Text></G.Stack>,
      actions: <><G.Button variant="primary">Lưu thành phiên bản 8</G.Button><G.Button>Chạy ngay</G.Button></>,
    }}><G.Text>Sơ đồ</G.Text></G.Page>
  ),
  play: async ({ canvasElement }) => {
    const box = (part: string) => {
      const rect = canvasElement.querySelector(`.starci-core-page-header-${part}`)?.getBoundingClientRect();
      if (rect === undefined) throw new Error(`no ${part}`);
      return rect;
    };
    const title = box('title');
    const middle = (title.top + title.bottom) / 2;
    const parts = window.matchMedia('(max-width: 30rem)').matches ? ['mark'] : ['mark', 'actions'];
    for (const part of parts) {
      const rect = box(part);
      await expect(Math.abs(rect.top - box('title-line').top)).toBeLessThanOrEqual(1);
      await expect(rect.top).toBeLessThan(middle);
      await expect(rect.bottom).toBeGreaterThan(middle);
    }
  },
};

/** On a phone a toolbar that folds to one "Lọc" button has no line of its own: it ends the tabs' line, or without tabs the title's. */
export const LoneFilterPhone: Story = {
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'phone375', isRotated: false } },
  render: () => <div data-lone="tabs"><LoneFilterPage views /></div>,
  play: async ({ canvasElement }) => {
    if (!window.matchMedia('(max-width: 30rem)').matches) return;
    await waitFor(() => {
      const fold = canvasElement.querySelector('.starci-core-page-toolbar-collapse')?.getBoundingClientRect();
      const strip = canvasElement.querySelector('.starci-core-page-header-tabrow')?.getBoundingClientRect();
      if (fold === undefined || strip === undefined) throw new Error('The header has not drawn its tabs and its filter');
      void expect(fold.width).toBeGreaterThan(0);
      void expect(fold.top).toBeLessThan(strip.bottom);
      void expect(fold.left).toBeGreaterThanOrEqual(strip.right - 1);
      void expect(fold.right).toBeLessThanOrEqual(window.innerWidth);
    });
  },
};

/** The same without tabs: the button shares the title's line, the trail keeps the whole line above. */
export const LoneFilterPhoneNoTabs: Story = {
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'phone375', isRotated: false } },
  render: () => <LoneFilterPage views={false} />,
  play: async ({ canvasElement }) => {
    if (!window.matchMedia('(max-width: 30rem)').matches) return;
    const fold = canvasElement.querySelector('.starci-core-page-toolbar-collapse')?.getBoundingClientRect();
    const title = canvasElement.querySelector('h1')?.getBoundingClientRect();
    if (fold === undefined || title === undefined) throw new Error('The header has not drawn its title and its filter');
    await expect(fold.top).toBeLessThan(title.bottom);
    await expect(fold.left).toBeGreaterThanOrEqual(title.right);
  },
};
