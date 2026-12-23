import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/PageToolbar', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Stack gap="section">
    <G.PageToolbar
      label="Lọc danh sách đơn hàng"
      tabs={{
        label: 'Trạng thái đơn',
        selectedKey: 'open',
        onSelect: () => undefined,
        items: [
          { id: 'all', label: 'Tất cả', count: 42 },
          { id: 'open', label: 'Cần xử lý', count: 6, isAttention: true },
        ],
      }}
      search={<G.SearchField label="Tìm đơn hàng" placeholder="Tìm theo mã đơn hoặc tên khách" />}
      actions={<G.Button variant="border">Xuất bảng tính</G.Button>}
    />
    <G.PageToolbar
      label="Đang tải thanh lọc"
      tabs={{
        label: 'Trạng thái đơn',
        selectedKey: 'all',
        onSelect: () => undefined,
        items: [{ id: 'all', label: 'Tất cả', count: 10 }],
      }}
      isLoading
    />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };

const channels = ['Tất cả', 'Zalo', 'Facebook', 'Website', 'Instagram'].map((label) => ({ id: label, label, count: 0 }));
const views = { label: 'Hội thoại', selectedKey: 'all', onSelect: () => undefined, items: [{ id: 'all', label: 'Tất cả' }, { id: 'waiting', label: 'Chờ trả lời' }] };
const channelStrip = { kind: 'filter' as const, label: 'Kênh', selectedKey: 'Tất cả', onSelect: () => undefined, items: channels };

/** A pane's filter strip bleeds over the pane's insets: it takes the free width of the head before it scrolls, and stops at a control on its row. */
export const PaneStrip: Story = {
  render: () => (
    <G.Stack gap="section">
      {[
        { id: 'alone', strip: channelStrip },
        { id: 'end', strip: { ...channelStrip, end: <G.Button variant="border">Lọc</G.Button> } },
      ].map(({ id, strip }) => (
        <div key={id} data-strip={id} style={{ height: 240 }}>
          <G.PaneGrid label="Hộp thư" areas={['list']}>
            <G.Pane area="list" head={{ title: 'Hội thoại', tabs: [views, strip] }}>
              <G.PaneSection><G.Text tone="muted">Chưa có hội thoại</G.Text></G.PaneSection>
            </G.Pane>
          </G.PaneGrid>
        </div>
      ))}
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    for (const id of ['alone', 'end']) {
      const host = canvasElement.querySelector<HTMLElement>(`[data-strip="${id}"]`);
      const row = host?.querySelector<HTMLElement>('.starci-core-page-toolbar-row');
      const frame = row?.querySelector<HTMLElement>('.starci-core-tabs-frame');
      const list = frame?.querySelector<HTMLElement>('[role="tablist"]');
      const scroller = list?.parentElement;
      if (row == null || frame == null || list == null || scroller == null) throw new Error(`${id}: no filter strip in the pane head`);
      const end = row.querySelector<HTMLElement>('.starci-core-page-toolbar-end');
      // On a narrow pane the control stands under the strip, which then has the whole row.
      const beside = end !== null && end.getBoundingClientRect().top < frame.getBoundingClientRect().bottom ? end : undefined;
      const room = row.clientWidth - (beside === undefined ? 0 : beside.offsetWidth + 8);
      if (list.offsetWidth <= room && scroller.scrollWidth > scroller.clientWidth + 1) throw new Error(`${id}: the strip scrolls (${String(scroller.clientWidth)} of ${String(scroller.scrollWidth)}) with ${String(room)}px of room`);
      if (beside !== undefined && frame.getBoundingClientRect().right > beside.getBoundingClientRect().left + 0.5) throw new Error(`${id}: the strip lies over the control beside it`);
      const pane = row.closest('[data-component="Pane"]')?.getBoundingClientRect();
      if (pane !== undefined && frame.getBoundingClientRect().right > pane.right + 1) throw new Error(`${id}: the strip leaves its pane`);
    }
  },
};
