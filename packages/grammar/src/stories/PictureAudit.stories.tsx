import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nProvider } from 'react-aria-components';
import { expect, userEvent, within } from 'storybook/test';
import * as G from '../common/index.js';
import { BellGlyph, BookGlyph, ChartGlyph, HomeGlyph } from './fixtures.js';

/** What the picture audit of 2026-12-23 found in shipped pages and rooted in a component: one story per repair, each failing without it. */
const meta: Meta = { title: 'Catalog/Picture audit repairs', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const box = (node: Element | null | undefined) => {
  if (node == null) throw new Error('part not drawn');
  return node.getBoundingClientRect();
};
const opacityOf = (node: Element | null | undefined) => {
  let opacity = 1;
  for (let at = node ?? null; at !== null; at = at.parentElement) opacity *= Number(getComputedStyle(at).opacity);
  return opacity;
};

/** The folded item of a side bar wears the open page's own glyph beside its name; the group's glyph ends the row, so it still reads as a menu. */
export const SidebarMoreGlyph: Story = {
  render: () => (
    <div style={{ width: '16rem', height: '20rem', display: 'flex' }}>
      <G.Sidebar
        label="Workspace"
        groups={[{ id: 'main', items: [{ id: 'home', label: 'Tổng quan', source: HomeGlyph }] }]}
        more={{ label: 'Thêm', source: BookGlyph, groups: [{ id: 'all', items: [{ id: 'data', label: 'Dữ liệu', source: ChartGlyph }, { id: 'links', label: 'Kết nối', source: BellGlyph, badge: 3 }] }] }}
        selectedKey="data"
        onAction={() => {}}
      />
      <div hidden><G.Icon source={ChartGlyph} usage="control" /></div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const trigger = canvasElement.querySelector('[data-grammar-sidebar-more-trigger]');
    const own = canvasElement.querySelector('[hidden] svg')?.innerHTML;
    await expect(trigger?.querySelector('svg')?.innerHTML).toBe(own);
    await expect(box(trigger?.querySelector('[data-grammar-sidebar-more-mark]')).left).toBeGreaterThan(box(trigger?.querySelector('.starci-core-sidebar-item-label')).left);
  },
};

const linesOf = (heading: Element) => {
  const range = document.createRange();
  range.selectNodeContents(heading);
  const widths = new Map<number, number>();
  for (const rect of Array.from(range.getClientRects())) widths.set(Math.round(rect.top), (widths.get(Math.round(rect.top)) ?? 0) + rect.width);
  return [...widths.values()];
};

/** A heading that wraps never leaves one word alone on its last line. */
export const HeadingBalance: Story = {
  render: () => (
    <div>
      <G.Stack gap="section">
        <G.Heading level={1} scale="display">Hệ điều hành cho doanh nghiệp vừa</G.Heading>
        <G.Heading level={2} scale="title">Quyền riêng tư và an toàn bảo mật cho bạn</G.Heading>
      </G.Stack>
    </div>
  ),
  play: async ({ canvasElement }) => {
    for (const heading of Array.from(canvasElement.querySelectorAll('[data-component="Heading"]'))) {
      // a line a hair too short for the whole title: without the rule its last word falls alone
      const holder = heading as HTMLElement;
      holder.style.whiteSpace = 'nowrap';
      const whole = linesOf(holder)[0] ?? 0;
      holder.style.whiteSpace = '';
      holder.style.inlineSize = `${whole * 0.98}px`;
      const lines = linesOf(holder);
      await expect(lines.length).toBeGreaterThan(1);
      await expect((lines.at(-1) ?? 0) / Math.max(...lines)).toBeGreaterThan(0.5);
    }
  },
};

/** The total of a bottom bar: a small word over the amount, the amount the larger and in full ink. */
export const PinnedTotal: Story = {
  render: () => (
    <G.PinnedActionBar label="Đặt hàng" visibility="always" total={{ label: 'Tổng thanh toán', amount: '15.833.232 ₫' }} commit={<G.Button variant="primary">Đặt hàng</G.Button>} />
  ),
  play: async ({ canvasElement }) => {
    const [word, amount] = ['dt', 'dd'].map((part) => canvasElement.querySelector(`[data-grammar-pinned-total] ${part}`));
    if (word == null || amount == null) throw new Error('no total');
    await expect(parseFloat(getComputedStyle(amount).fontSize)).toBeGreaterThan(parseFloat(getComputedStyle(word).fontSize));
    await expect(getComputedStyle(amount).color).not.toBe(getComputedStyle(word).color);
    await expect(Math.abs(box(canvasElement.querySelector('[data-component="Button"]')).top - box(word).top)).toBeLessThan(24);
  },
};

/** A tile with a price says the price and what the choice gives. */
export const AmountTilesDescribe: Story = {
  render: () => (
    <G.RadioGroup
      label="Gói"
      defaultValue="a"
      options={['a', 'b', 'c', 'd'].map((id) => ({ value: id, label: `Gói ${id.toUpperCase()}`, detail: '406.700 ₫', description: '3 người, 40.000 credit' }))}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getAllByText('3 người, 40.000 credit')).toHaveLength(4);
    await expect(within(canvasElement).getAllByText(/406\.700/)).toHaveLength(4);
  },
};

/** A fact with a mark keeps its value in the value's column: the mark and the word are one cell. */
export const LedDescription: Story = {
  render: () => (
    <G.DescriptionList
      items={[
        { id: 'owner', lead: { avatar: { name: 'Lan Nguyễn' } }, term: 'Phụ trách', description: 'Lan Nguyễn' },
        { id: 'channel', lead: { icon: BellGlyph }, term: 'Kênh', description: 'Zalo' },
        { id: 'plain', term: 'Mã', description: 'DH-1003' },
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    const values = Array.from(canvasElement.querySelectorAll('dd')).map((value) => box(value));
    const terms = Array.from(canvasElement.querySelectorAll('dt')).map((term) => box(term));
    await expect(new Set(values.map((value) => Math.round(value.left))).size).toBe(1);
    for (const [index, value] of values.entries()) await expect(value.top).toBeLessThan(terms[index]?.bottom ?? 0);
  },
};

/** The facts of a sequence read one way in every card, and a stage that is only its name stands level with its number. */
export const StepSequenceFacts: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.StepSequence
        label="Lộ trình"
        steps={[
          { id: '1', title: 'Triển khai', facts: [{ label: 'Đầu ra', value: 'Biên bản bàn giao' }] },
          { id: '2', title: 'Pilot', facts: [{ label: 'Đầu ra', value: 'Bằng chứng pilot, biên bản nghiệm thu và quyết định tiếp tục hay dừng của người chịu trách nhiệm' }] },
        ]}
      />
      <G.StepSequence label="Chỉ tên" orientation="vertical" steps={[{ id: '1', title: 'Tìm hiểu' }, { id: '2', title: 'Thiết kế' }]} />
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    for (const fact of Array.from(canvasElement.querySelectorAll('.starci-core-step-sequence-fact'))) {
      await expect(Math.abs(box(fact.querySelector('dt')).top - box(fact.querySelector('dd')).top)).toBeLessThanOrEqual(2);
    }
    const item = canvasElement.querySelector('[data-grammar-orientation="vertical"] .starci-core-step-sequence-item');
    const middle = (node: Element | null | undefined) => box(node).top + box(node).height / 2;
    await expect(Math.abs(middle(item?.querySelector('[data-component="IconTile"]')) - middle(item?.querySelector('.starci-core-step-sequence-title')))).toBeLessThanOrEqual(1);
  },
};

const Artwork = ({ height }: { readonly height: number }) => <svg data-artwork="true" width={height * 2} height={height} viewBox="0 0 2 1" aria-hidden="true"><rect width="2" height="1" fill="currentColor" /></svg>;

/** Cards of one row are as tall as the tallest, and each artwork stands in the middle of its own. */
export const SpecimenCentred: Story = {
  render: () => (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
      <G.SpecimenCard kind="artwork" label="Nhỏ" artwork={<Artwork height={40} />} />
      <G.SpecimenCard kind="artwork" label="Lớn" artwork={<Artwork height={80} />} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    for (const card of Array.from(canvasElement.querySelectorAll('[data-component="SpecimenCard"]'))) {
      const art = box(card.querySelector('[data-artwork]'));
      await expect(Math.abs(art.top - box(card).top - (box(card).bottom - art.bottom))).toBeLessThanOrEqual(1);
    }
  },
};

/** An unavailable command fades, its reason does not; a choice locked on keeps its words in ink. */
export const LockedWords: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.ListBox
        label="Người phụ trách"
        selectionMode="multiple"
        selectedIds={['lan']}
        items={[
          { id: 'lan', label: 'Lan Nguyễn', description: 'Chủ', isDisabled: true },
          { id: 'linh', label: 'Khánh Linh', description: 'Quản lý' },
          { id: 'nam', label: 'Hoàng Nam', description: 'Đã nghỉ việc', isDisabled: true },
        ]}
      />
      <G.DropdownMenu
        trigger={<G.Button>Mở</G.Button>}
        onAction={() => {}}
        entries={[{ id: 'edit', label: 'Đổi tên' }, { id: 'remove', label: 'Xoá phòng ban', description: 'Đang có agent Đặt lịch', isDisabled: true, tone: 'danger' }]}
      />
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    const list = within(canvasElement);
    await expect(opacityOf(list.getByText('Lan Nguyễn'))).toBe(1);
    await expect(opacityOf(list.getByText('Chủ'))).toBe(1);
    await expect(opacityOf(list.getByText('Hoàng Nam'))).toBeLessThan(1);
    await expect(opacityOf(list.getByText('Đã nghỉ việc'))).toBe(1);
    await userEvent.click(list.getByRole('button', { name: 'Mở' }));
    const reason = await within(document.body).findByText('Đang có agent Đặt lịch');
    const item = reason.closest('[data-grammar-menu-item]');
    await expect(getComputedStyle(item as Element).opacity).toBe('1');
    await expect(getComputedStyle(reason).opacity).toBe('1');
    await expect(Number(getComputedStyle(within(document.body).getByText('Xoá phòng ban')).opacity)).toBeLessThan(1);
  },
};

/** An empty date field speaks Vietnamese on a Vietnamese page. */
export const DateWords: Story = {
  render: () => (
    <I18nProvider locale="vi-VN"><div style={{ width: 300 }}><G.DateField label="Từ ngày" /></div></I18nProvider>
  ),
  play: async ({ canvasElement }) => {
    const words = Array.from(canvasElement.querySelectorAll('.starci-core-date-segment')).map((part) => part.textContent?.replace(/[\u2066-\u2069]/gu, '').trim());
    await expect(words.filter((word) => word !== '/')).toEqual(['ngày', 'tháng', 'năm']);
  },
};

/** A time keeps its date on one line, and a footer's links are touch high on a phone. */
export const PhoneWords: Story = {
  parameters: { viewport: { defaultViewport: 'mobile1' } },
  render: () => (
    <G.Stack gap="section">
      <G.Section kind="list" title="Khoá API" empty="Chưa có khoá" items={[{ id: 'a', title: 'laptop-an', description: 'Chủ sở hữu · Dùng gần nhất: 15:00 20/12/2026' }]} />
      <G.Footer label="Chân trang" groups={[{ id: 'a', label: 'Nền tảng', links: ['Tổng quan', 'Chuỗi vận hành', 'Bảng giá'].map((label) => ({ id: label, label, href: '#' })) }]} />
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('.starci-core-list-row-description')?.textContent).toContain('15:00\u00a020/12/2026');
    if (window.innerWidth > 640) return;
    for (const link of Array.from(canvasElement.querySelectorAll('.starci-core-footer-links a'))) await expect(box(link).height).toBeGreaterThanOrEqual(44);
  },
};

/** What a stage comes to stands on its own line under the name, and the first cards of every stage stand level, also beside a stage that states none. */
export const BoardStageTotals: Story = {
  render: () => (
    <G.Board
      label="Đơn hàng"
      columns={[
        { id: 'new', title: 'Đơn mới', count: 1, fact: '450.000 ₫', items: [{ id: '1', title: 'DH-1001' }], empty: 'Chưa có' },
        { id: 'paid', title: 'Đã thanh toán', count: 2, fact: '1.740.000 ₫', items: [{ id: '3', title: 'DH-1003' }], empty: 'Chưa có' },
        { id: 'back', title: 'Trả hàng', count: 1, items: [{ id: '4', title: 'DH-1004' }], empty: 'Chưa có' },
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    const tops = Array.from(canvasElement.querySelectorAll('.starci-core-board-cards')).map((cards) => Math.round(box(cards).top));
    await expect(tops).toHaveLength(3);
    await expect(new Set(tops).size).toBe(1);
    const column = canvasElement.querySelector('[data-grammar-board-column="paid"]');
    await expect(box(column?.querySelector('[data-grammar-board-fact]')).top).toBeGreaterThanOrEqual(box(column?.querySelector('[data-component="Heading"]')).bottom - 1);
  },
};

/** An image given a width and a measure obeys the smaller of the two. */
export const ImageBothCaps: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <div style={{ width: 1200 }}>
      <G.Image src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 2 1'%3E%3Crect width='2' height='1'/%3E%3C/svg%3E" alt="Minh hoạ" width={1000} height={500} measure="compact" />
    </div>
  ),
  play: async ({ canvasElement }) => { await expect(box(canvasElement.querySelector('[data-component="Image"]')).width).toBeLessThan(600); },
};

/** The rows of a single choice take a brand's logo, and so do a list row and a fact. */
export const LogosInRows: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.RadioGroup label="Nguồn" appearance="rows" defaultValue="a" options={[{ value: 'a', label: 'Google', description: 'Đăng nhập', logo: 'google' }, { value: 'b', label: 'GitHub', description: 'Mã nguồn', logo: 'github' }]} />
      <G.Section kind="list" title="Tài khoản" empty="Chưa có tài khoản" items={[{ id: 'g', title: 'Google', leading: { avatar: { name: 'Google', mark: { logo: <G.BrandMark name="google" /> } } } }]} />
      <G.DescriptionList items={[{ id: 'g', lead: { avatar: { name: 'GitHub', mark: { logo: <G.BrandMark name="github" /> } } }, term: 'Đăng nhập', description: 'GitHub' }]} />
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelectorAll('.starci-core-brand-mark')).toHaveLength(4);
    // a black logo with no plate behind it wears the ink of the words beside it
    const github = canvasElement.querySelector('.starci-core-avatar [data-grammar-brand-mark="github"]');
    await expect(getComputedStyle(github as Element).color).toBe(getComputedStyle(canvasElement.querySelector('dd') as Element).color);
  },
};
