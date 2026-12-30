import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';
import { expect, userEvent, waitFor } from 'storybook/test';
import * as G from '../common/index.js';
import { HeroMegaphone } from './heroicons.js';

/**
 * PANE-GRID-STACKED (0.37.14): below the stacking breakpoint (48rem of the grid's own width) the panes stop owning their scroll and grow with their content, so the page scrolls
 * once; the aside is the first block of the well (before: each pane clipped its content and the well overlapped the aside's last lines).
 */
const meta: Meta = { title: 'Surfaces/Pane grid stacked' };
export default meta;
type Story = StoryObj;

const ASIDE_ROWS = Array.from({ length: 5 }, (_, i) => ({ id: `a${i}`, title: `Item ${i + 1}`, description: 'Description of the item sits on the second line' }));
const WELL_ROWS = Array.from({ length: 6 }, (_, i) => ({ id: `w${i}`, title: `Milestone ${i + 1}`, description: '0/3 tasks done', href: `#m${i}` }));

const Detail = () => (
  <G.PaneGrid label="Details" areas={{ base: ['aside', 'main'], wide: ['main aside'] }} columns={{ base: ['fill'], wide: ['fill', 'standard'] }}>
    <G.Pane area="aside" content="full" label="Info">
      <G.PaneSection>
        <G.Section kind="list" title="Repository" items={ASIDE_ROWS} empty={<G.EmptyNotice message="Empty" />} />
      </G.PaneSection>
    </G.Pane>
    <G.Pane area="main" label="Content">
      <G.PaneSection>
        <G.Section kind="list" title="Milestone" items={WELL_ROWS} empty={<G.EmptyNotice message="Empty" />} />
      </G.PaneSection>
    </G.Pane>
  </G.PaneGrid>
);

/** A head alone in its row beside a pane with none: Core draws no line between its panes, so none under this head; Offset Pop keeps its rule. */
export const LoneHead: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <div style={{ blockSize: 480 }}>
      <G.Page chrome="panes" header={{ breadcrumbs: 'root', title: 'Notes' }}>
        <G.PaneGrid label="Notes" areas={{ base: ['list'], medium: ['list main'] }} columns={{ base: ['fill'], medium: ['standard', 'fill'] }}>
          <G.Pane area="list" content="full" label="List"><G.PaneSection align="center"><G.PaneHeader title="Notes" /></G.PaneSection><G.PaneSection><G.Text>One note</G.Text></G.PaneSection></G.Pane>
          <G.Pane area="main" content="full" label="Note"><G.PaneSection grow><G.EmptyNotice message="Pick a note to open" /></G.PaneSection></G.Pane>
        </G.PaneGrid>
      </G.Page>
    </div>
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const head = canvasElement.querySelector('.starci-core-pane-section[data-grammar-pane-head="lone"]:has(> .starci-core-pane-header)');
      if (head === null) throw new Error('no lone head');
      const line = getComputedStyle(head).borderBlockEndColor;
      const isCore = head.closest('[data-grammar-family]')?.getAttribute('data-grammar-family') === 'core';
      if (isCore) void expect(line).toBe('rgba(0, 0, 0, 0)');
      else void expect(line).not.toBe('rgba(0, 0, 0, 0)');
    });
  },
};

/** In a host of a fixed height, a grid narrower than 48rem (390 and 600 here; 768 and up lays the panes side by side) shows the aside first, whole, and the well below it: no pane clips, no overlap, and the host scrolls once. */
export const AsideThenWell: Story = {
  render: () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div data-width="390" style={{ inlineSize: 390, blockSize: 480, overflowY: 'auto' }}><Detail /></div>
      <div data-width="600" style={{ inlineSize: 600, blockSize: 480, overflowY: 'auto' }}><Detail /></div>
    </div>
  ),
};

/*
 * contexts/ui/structure/surface/bare-or-surface.yaml, when a list is bare and when it stands in a surface: beside a pane that has a surface (the content it opens) a list column is bare. In every other pane without a
 * surface the list keeps its own at every width: on a phone nothing stands beside the column, and two panes on the ground stay on it side by side.
 */
const SESSIONS: ReadonlyArray<G.ListBoxItem> = [
  { id: 'video', label: 'Kịch bản video combo cổ vai gáy', description: 'Chờ bạn · 3 tin · bản 1 · 22/12', leading: <G.Avatar name="Claude" size="md" /> },
  { id: 'price', label: 'Bảng giá tháng 12', description: 'Chờ bạn · 3 tin · bản 2 · 22/12', leading: <G.Avatar name="ChatGPT" size="md" /> },
  { id: 'care', label: 'Tin chăm sóc khách cũ', description: 'Chờ bạn · 3 tin · bản 3 · 22/12', leading: <G.Avatar name="Gemini" size="md" /> },
];
const pressRow = (id: string, title: string): G.SectionRow => ({ id, title, description: 'Mở để xem', href: `#${id}` });

const ListShell = ({ children }: { readonly children: ReactNode }) => (
  <div style={{ blockSize: 844, display: 'flex', flexDirection: 'column' }}>
    <G.Page chrome="panes" header={{ breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'home', label: 'Hoa Mộc Spa', href: '#' }, { id: 'studio', label: 'Studio' }] }, title: 'Studio' }}>
      <G.PaneGrid label="Studio" areas={{ base: ['list'], medium: ['list room'] }} columns={{ base: ['fill'], medium: ['list', 'fill'] }}>
        <G.Pane area="list" content="full" label="Phiên"><G.PaneSection gap="section" scroll={{ label: 'Phiên' }}>{children}</G.PaneSection></G.Pane>
        <G.Pane area="room" label="Phòng"><G.PaneSection align="center" grow><G.EmptyNotice message="Chọn một phiên bên trái" /></G.PaneSection></G.Pane>
      </G.PaneGrid>
    </G.Page>
  </div>
);

/** What an element is painted with, its own box or the sheet painted behind a group's options. */
const sheetOf = (element: Element, pseudo?: string) => {
  const css = getComputedStyle(element, pseudo);
  return css.backgroundColor !== 'rgba(0, 0, 0, 0)' && (css.boxShadow !== 'none' || css.borderTopWidth === '2px');
};
const one = (root: Element, selector: string) => {
  const found = root.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
};
const lines = (rows: ReadonlyArray<Element>) => rows.filter((row) => getComputedStyle(row).backgroundImage.includes('gradient') && !getComputedStyle(row).backgroundImage.includes('rgba(0, 0, 0, 0)')).length;
/** The list column has the page to itself (the grid stacks under 48rem). */
const isAlone = (root: Element) => one(root, '.starci-core-pane-grid').getBoundingClientRect().width < 768;

export const ListColumn: Story = {
  render: () => (
    <ListShell>
      <G.Section ariaLabel="Phiên" filter={<G.Tabs kind="filter" inset="none" label="Trạng thái" selectedKey="doing" onSelect={() => undefined} items={[{ id: 'doing', label: 'Đang làm', count: 3 }, { id: 'done', label: 'Đã xong', count: 6 }]} />}>
        <G.ListBox label="Phiên" items={SESSIONS} selectionIndicator="none" defaultSelectedIds={['care']} />
      </G.Section>
    </ListShell>
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const list = one(canvasElement, '.starci-core-list-box');
      const rows = [...list.querySelectorAll<HTMLElement>('.starci-core-list-box-item')];
      void expect(rows).toHaveLength(3);
      void expect(sheetOf(list)).toBe(isAlone(canvasElement));
      if (!isAlone(canvasElement)) return;
      const box = list.getBoundingClientRect();
      // inside the page's gutters, as tall as its rows, the filter above it on the ground
      void expect(box.left).toBeGreaterThanOrEqual(12);
      void expect(box.right).toBeLessThanOrEqual(window.innerWidth - 12);
      for (const row of rows) void expect(Math.round(row.getBoundingClientRect().left - box.left)).toBeGreaterThanOrEqual(8);
      void expect(box.right - (rows[0]?.getBoundingClientRect().right ?? 0)).toBeGreaterThanOrEqual(8);
      void expect(box.bottom - (rows.at(-1)?.getBoundingClientRect().bottom ?? 0)).toBeGreaterThanOrEqual(8);
      void expect(box.bottom - (rows.at(-1)?.getBoundingClientRect().bottom ?? 0)).toBeLessThanOrEqual(11);
      void expect(one(canvasElement, '.starci-core-section-filter').getBoundingClientRect().bottom).toBeLessThan(box.top);
      // two seams for three rows, and the one that meets the filled last row is gone
      void expect(lines(rows)).toBe(1);
      // a filled row and its ring stay inside the rounded end: the corners are concentric, or tighter
      const last = getComputedStyle(rows.at(-1) ?? list);
      void expect(Number.parseFloat(last.borderBottomLeftRadius) + 8).toBeGreaterThanOrEqual(Number.parseFloat(getComputedStyle(list).borderBottomLeftRadius) - 1);
    });
    if (!isAlone(canvasElement)) return;
    // the keyboard's ring: drawn, and wholly inside the sheet's 8
    const user = userEvent.setup();
    for (let step = 0; step < 12 && document.activeElement?.matches('.starci-core-list-box-item') !== true; step += 1) await user.tab();
    const row = document.activeElement;
    if (row === null || !row.matches('.starci-core-list-box-item')) throw new Error('no option takes the focus');
    await waitFor(() => {
      const ring = getComputedStyle(row);
      const isOutlined = ring.outlineStyle !== 'none' && Number.parseFloat(ring.outlineWidth) >= 2;
      void expect(isOutlined || ring.boxShadow !== 'none').toBe(true);
      if (isOutlined) void expect(Number.parseFloat(ring.outlineWidth) + Number.parseFloat(ring.outlineOffset)).toBeLessThanOrEqual(8);
      void expect(Number.parseFloat(ring.borderBottomLeftRadius)).toBeGreaterThan(0);
    });
  },
};

/** `Section kind="list"` in the same column: pressed rows take the surface, rows only read stay on the ground. */
export const ListColumnRows: Story = {
  render: () => (
    <ListShell>
      <G.Section kind="list" title="Việc hôm nay" items={[pressRow('a', 'Gọi lại khách'), pressRow('b', 'Duyệt báo giá'), pressRow('c', 'Gửi nhắc hẹn')]} empty={<G.EmptyNotice message="Trống" />} />
      <G.Section kind="list" title="Ghi nhận" items={[{ id: 'r1', title: 'Đã xác minh', description: '10:12' }, { id: 'r2', title: 'Đã kết nối', description: '10:15' }]} empty={<G.EmptyNotice message="Trống" />} />
    </ListShell>
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const [pressed, read] = [...canvasElement.querySelectorAll('.starci-core-section-list')];
      if (pressed === undefined || read === undefined) throw new Error('two lists');
      void expect(sheetOf(pressed)).toBe(isAlone(canvasElement));
      void expect(sheetOf(read)).toBe(false);
    });
  },
};

/** Groups: each heading on the ground, one surface round each group's options. */
export const ListColumnGroups: Story = {
  render: () => <ListShell><G.ListBox label="Hội thoại" selectionMode="none" onAction={() => undefined} sections={[{ id: 'today', label: 'Hôm nay', items: SESSIONS.slice(0, 2) }, { id: 'old', label: 'Trước đó', items: SESSIONS.slice(2) }]} /></ListShell>,
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const groups = [...one(canvasElement, '.starci-core-list-box').querySelectorAll('[role="group"]')];
      void expect(groups).toHaveLength(2);
      void expect(sheetOf(one(canvasElement, '.starci-core-list-box'))).toBe(false);
      for (const group of groups) {
        const sheet = getComputedStyle(group, '::before');
        void expect(sheet.content !== 'none' && sheetOf(group, '::before')).toBe(isAlone(canvasElement));
        if (!isAlone(canvasElement)) continue;
        const heading = one(group, '[data-grammar-list-section-header]').getBoundingClientRect();
        const top = group.getBoundingClientRect().bottom - Number.parseFloat(sheet.height);
        void expect(top - heading.bottom).toBeGreaterThanOrEqual(4);
        void expect(one(group, '.starci-core-list-box-item').getBoundingClientRect().top).toBeGreaterThanOrEqual(top);
      }
    });
  },
};

/** An empty and a failed list have no surface at any width. */
export const ListColumnEmpty: Story = {
  render: () => (
    <ListShell>
      <G.ListBox label="Trống" items={[]} emptyContent={<G.EmptyNotice message="Chưa có phiên nào" actionLabel="Bắt đầu phiên" onAction={() => undefined} />} />
      <G.ListBox label="Lỗi" items={[]} error={{ message: 'Chưa tải được phiên' }} />
      <G.Section kind="list" title="Việc" items={[]} empty={<G.EmptyNotice message="Chưa có việc" actionLabel="Thêm việc" onAction={() => undefined} />} />
    </ListShell>
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() => { void expect(canvasElement.querySelectorAll('.starci-core-list-box')).toHaveLength(2); });
    for (const list of canvasElement.querySelectorAll('.starci-core-list-box')) await expect(sheetOf(list)).toBe(false);
    await expect(canvasElement.querySelector('.starci-core-section-list')).toBeNull();
  },
};

/** A tree of notes follows the rule, without lines. */
export const ListColumnTree: Story = {
  render: () => <ListShell><G.FileTree label="Ghi chú" defaultExpandedIds={['services']} selectedId="price" nodes={[{ id: 'services', name: 'Dịch vụ', kind: 'folder', children: [{ id: 'price', name: 'Bảng giá', kind: 'note' }] }, { id: 'rules', name: 'Nội quy', kind: 'note' }]} /></ListShell>,
  play: async ({ canvasElement }) => {
    await waitFor(() => { void expect(sheetOf(one(canvasElement, '.starci-core-file-tree'))).toBe(isAlone(canvasElement)); });
  },
};

/** On a page of its own a `ListBox` stands in the surface at every width, and inside a card it is bare. */
export const ListOnPageAndInCard: Story = {
  render: () => (
    <G.Page header={{ title: 'Nhân viên' }}>
      <G.ListBox label="Trên trang" items={SESSIONS} selectionMode="none" onAction={() => undefined} />
      <G.SurfaceCard label="Trong thẻ"><G.ListBox label="Trong thẻ" items={SESSIONS} selectionMode="none" onAction={() => undefined} /></G.SurfaceCard>
    </G.Page>
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const [page, card] = [...canvasElement.querySelectorAll('.starci-core-list-box')];
      if (page === undefined || card === undefined) throw new Error('two lists');
      void expect(sheetOf(page)).toBe(true);
      void expect(sheetOf(card)).toBe(false);
    });
  },
};

/** Two panes without a surface, as a page where a problem is read beside its editor: one column on a phone, side by side when wide. */
const GroundPanes = () => (
  <G.Page chrome="panes" header={{ breadcrumbs: 'root', title: 'Bài tập ghép cặp' }}>
    <G.PaneGrid label="Bài tập" areas={{ base: ['problem', 'work'], medium: ['problem work'] }} columns={{ base: ['fill'], medium: ['fill', 'fill'] }} rows={{ base: ['auto', 'auto'], medium: ['fill'] }}>
      <G.Pane area="problem" content="full" label="Đề bài">
        <G.PaneSection gap="section">
          <G.Section kind="list" title="Bài liên quan" items={[pressRow('a', 'Hai số cộng lại'), pressRow('b', 'Dãy con dài nhất'), pressRow('c', 'Ngoặc hợp lệ')]} empty={<G.EmptyNotice message="Trống" />} />
        </G.PaneSection>
      </G.Pane>
      <G.Pane area="work" content="full" label="Bài làm">
        <G.PaneSection gap="section">
          <G.Accordion label="Gợi ý" items={[{ id: 'one', title: 'Gợi ý 1', content: <G.Text>Đi từ hai đầu dãy.</G.Text> }, { id: 'two', title: 'Gợi ý 2', content: <G.Text>Ghi lại số đã gặp.</G.Text> }]} />
        </G.PaneSection>
      </G.Pane>
    </G.PaneGrid>
  </G.Page>
);

/** A chat workspace: the list column, the thread it opens (the pane with a surface) and a side pane of facts. */
const ChatPanes = () => (
  <G.Page chrome="panes" layout="workspace" header={{ breadcrumbs: 'root', title: 'Tin nhắn' }}>
    <G.PaneGrid label="Tin nhắn" areas={{ base: ['list'], medium: ['list thread'], wide: ['list thread side'] }} columns={{ base: ['fill'], medium: ['list', 'fill'], wide: ['list', 'fill', 'list'] }}>
      <G.Pane area="list" content="full" label="Cuộc trò chuyện"><G.PaneSection gap="section"><G.ListBox label="Cuộc trò chuyện" items={SESSIONS} selectionIndicator="none" defaultSelectedIds={['care']} /></G.PaneSection></G.Pane>
      <G.Pane area="thread" label="Nội dung"><G.PaneSection align="center" grow><G.EmptyNotice message="Chọn một cuộc trò chuyện" /></G.PaneSection></G.Pane>
      <G.Pane area="side" content="full" label="Khách hàng"><G.PaneSection><G.Section kind="list" title="Việc cần làm" items={[pressRow('call', 'Gọi lại khách'), pressRow('quote', 'Gửi báo giá')]} empty={<G.EmptyNotice message="Trống" />} /></G.PaneSection></G.Pane>
    </G.PaneGrid>
  </G.Page>
);

/** A width of its own round one page: the grid reads its own width, so both arrangements stand in one view. */
const Width = ({ of, name, children }: { readonly of: 390 | 1440; readonly name: string; readonly children: ReactNode }) => (
  <div data-case={`${name}-${String(of)}`} style={{ inlineSize: of, blockSize: 560, flex: 'none', display: 'flex', flexDirection: 'column' }}>{children}</div>
);

/** Where no pane has a surface the list and the accordion keep theirs at 390 and at 1440; beside the thread of a chat workspace the lists are bare. */
export const SurfaceAtEveryWidth: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <div style={{ display: 'grid', gridTemplateColumns: 'max-content max-content', gap: 24, inlineSize: 'max-content' }}>
      <Width of={390} name="ground"><GroundPanes /></Width>
      <Width of={1440} name="ground"><GroundPanes /></Width>
      <Width of={390} name="chat"><ChatPanes /></Width>
      <Width of={1440} name="chat"><ChatPanes /></Width>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const at = (name: string, selector: string) => one(canvasElement, `[data-case="${name}"] ${selector}`);
    await waitFor(() => {
      for (const width of ['390', '1440']) {
        void expect(sheetOf(at(`ground-${width}`, '.starci-core-section-list'))).toBe(true);
        void expect(sheetOf(at(`ground-${width}`, '.starci-core-generic-accordion'))).toBe(true);
      }
      void expect(sheetOf(at('chat-390', '.starci-core-list-box'))).toBe(true);
      void expect(sheetOf(at('chat-1440', '.starci-core-list-box'))).toBe(false);
      void expect(sheetOf(at('chat-1440', '.starci-core-section-list'))).toBe(false);
    });
  },
};

const MANY = Array.from({ length: 11 }, (_, i) => ({ id: `m${i}`, title: `Milestone ${i + 1}`, description: '0/3 items proven', href: `#m${i}` }));

const ASIDE_ROWS_STACKED = Array.from({ length: 4 }, (_, i) => ({ id: `a${i}`, title: `Item ${i + 1}`, description: 'The item description sits on the second line' }));

const StackedPage = () => (
  <G.Page chrome="panes" layout="workspace" header={{ title: 'Book shop' }}>
    <G.PaneGrid label="Details" areas={{ base: ['aside', 'main'], wide: ['main aside'] }} columns={{ base: ['fill'], wide: ['fill', 'standard'] }}>
      <G.Pane area="aside" content="full" label="Info">
        <G.PaneSection><G.Section kind="list" title="Codes" items={ASIDE_ROWS_STACKED} empty={<G.EmptyNotice message="Empty" />} /></G.PaneSection>
      </G.Pane>
      <G.Pane area="main" scroll label="Content">
        <G.PaneSection gap="section"><G.Section kind="list" title="Milestone" count={11} items={MANY} empty={<G.EmptyNotice message="Empty" />} /></G.PaneSection>
      </G.Pane>
    </G.PaneGrid>
  </G.Page>
);

export const StackedPanesNoGap: Story = {
  name: 'Stacked panes, no blank band (390)',
  parameters: { layout: 'fullscreen' },
  render: () => <StackedPage />,
};

StackedPanesNoGap.parameters = { ...{ grammar: { bleed: false } }, ...StackedPanesNoGap.parameters };

/** A list bar with a way back over a head whose words and commands wrap: stacked, each head is as tall as what it holds; side by side they share one height. */
const TwoHeads = () => (
  <G.Page chrome="panes" layout="workspace" header={{ title: 'Orders' }}>
    <G.PaneGrid label="Orders" areas={{ base: ['list', 'main'], medium: ['list main'] }} columns={{ base: ['fill'], medium: ['standard', 'fill'] }}>
      <G.Pane area="list" content="full" label="List">
        <G.PaneSection><G.PaneHeader title="Orders" back={{ label: 'Back', onPress: () => undefined }} /></G.PaneSection>
      </G.Pane>
      <G.Pane area="main" content="full" label="Order">
        <G.PaneSection>
          <G.PaneHeader
            title="Order 1042"
            description="Placed at 9:40 today by the shop on Main street"
            actions={<><G.Switch label="Send mail" isLabelHidden defaultSelected /><G.Button variant="border" onPress={() => undefined}>Open the order</G.Button></>}
          />
        </G.PaneSection>
        <G.PaneSection gap="section">
          <G.Section title="Waits for you" filter={<G.Text tone="muted">You read the words first, then they are sent.</G.Text>}>
            <G.Section kind="list" layout="settings" ariaLabel="Steps" items={STEP_ROWS} empty={<G.EmptyNotice message="Empty" />} />
          </G.Section>
        </G.PaneSection>
      </G.Pane>
    </G.PaneGrid>
  </G.Page>
);

const STEP_ROWS = [
  { id: 'ask', title: 'Ask the customer again', description: 'Which colour and which size', leading: { icon: HeroMegaphone }, value: 'Always asks' },
  { id: 'offer', title: 'Send the offer', description: 'You refuse, then it is written again', leading: { icon: HeroMegaphone }, value: 'Always asks' },
];

export const StackedHeads: Story = {
  name: 'Stacked heads each take their own height',
  parameters: { layout: 'fullscreen' },
  render: () => <TwoHeads />,
};
