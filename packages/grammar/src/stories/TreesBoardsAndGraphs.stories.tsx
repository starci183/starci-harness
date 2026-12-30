import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { ErdMap, KnowledgeGraph, type ErdEntity, type ErdRelation } from '../core/ext/graph/index.js';
import '../core/ext/graph/styles.css';
import * as G from '../common/index.js';
import { noop } from './fixtures.js';
import { SAMPLE_BOUNDS, SAMPLE_EDGES, SAMPLE_NODES } from './knowledgeGraphSample.js';

/**
 * A board, an open accordion row, a history, a tree of files, two maps of records in a pane, a document and a sorted table, at their defaults and with long
 * Vietnamese words. Each story is read at 390 and at 1440, light and dark.
 */
const meta: Meta = { title: 'Reviews/Trees, boards and graphs', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const card = (id: string, title: string, description: string, channel: 'zalo' | 'email') => ({
  id, title, description, onPress: noop, leading: { avatar: { name: 'Nguyễn Thị Phương Thảo', channel } },
});

export const Stages: Story = {
  render: () => (
    <G.Board
      label="Phiếu mượn"
      columns={[
        { id: 'new', title: 'Mới nhận', count: 2, items: [card('1', 'Chị Nguyễn Thị Phương Thảo', 'Hỏi mượn thêm bốn quyển cho lớp học buổi tối', 'zalo'), card('2', 'Anh Trần Văn Bình', 'Gia hạn hai quyển đến cuối tháng này', 'email')], empty: <G.EmptyNotice message="Trống" /> },
        { id: 'wait', title: 'Chờ lấy', count: 0, items: [], empty: <G.EmptyNotice message="Chưa có phiếu nào" /> },
        { id: 'done', title: 'Đã trả', count: 1, items: [card('3', 'Chị Lê Thị Hoa', 'Trả đủ, sách còn mới', 'zalo')], empty: <G.EmptyNotice message="Trống" /> },
      ]}
    />
  ),
};

export const OpenRow: Story = {
  render: () => (
    <G.PaneGrid label="Phiếu" areas={['main']}><G.Pane area="main" label="Phiếu"><G.PaneSection><G.Accordion label="Phiếu mượn" defaultExpandedIds={['a']} items={[
      { id: 'a', title: 'Phiếu mượn của lớp học buổi tối', content: <G.Text>Bốn quyển, hẹn trả ngày mười bốn tháng một.</G.Text> },
      { id: 'b', title: 'Phiếu mượn của anh Trần Văn Bình', content: <G.Text>Hai quyển.</G.Text> },
    ]} /></G.PaneSection></G.Pane></G.PaneGrid>
  ),
};

export const History: Story = {
  render: () => (
    <G.PaneGrid label="Phiếu" areas={['main']}>
      <G.Pane area="main" label="Phiếu">
        <G.PaneSection>
          <G.Timeline label="Lịch sử" items={[
            { id: '1', title: 'Phiếu được lập', timeLabel: '09:10 hôm qua', description: 'Tại quầy tầng một' },
            { id: '2', title: 'Chờ người mượn đến lấy sách', timeLabel: '09:40 hôm qua', isCurrent: true, description: <G.Stack gap="inline"><G.Text>Sách đã để ở giá chờ, giữ đến hết ngày thứ sáu tuần này.</G.Text><G.Link href="#phieu">Xem phiếu</G.Link></G.Stack> },
          ]} />
        </G.PaneSection>
        <G.PaneSection><G.Text>Người mượn hẹn đến sau giờ làm.</G.Text></G.PaneSection>
      </G.Pane>
    </G.PaneGrid>
  ),
};

const TREE: readonly G.FileTreeNode[] = [
  { id: 'f', name: 'Sổ tay của quầy', kind: 'folder', children: [
    { id: 'a', name: 'Mẫu phiếu mượn sách cho lớp học buổi tối.md', kind: 'note', hint: 'Sửa lúc chín giờ sáng hôm qua' },
    { id: 'b', name: 'Giờ mở cửa.md', kind: 'note', hint: '2' },
    { id: 'c', name: 'Bản nháp hỏng.md', kind: 'note', tone: 'danger' },
  ] },
];

export const Files: Story = {
  render: () => (
    <div style={{ maxInlineSize: '18rem' }}>
      <G.FileTree label="Tệp" nodes={TREE} selectedId="a" defaultExpandedIds={['f']} menuLabel="Thêm thao tác" menuFor={() => [{ id: 'rename', label: 'Đổi tên' }]} onOpen={noop} />
    </div>
  ),
};

const GraphPane = ({ compact = false }: { readonly compact?: boolean }) => (
  <G.PaneGrid label="Sổ tay" areas={['main']}>
    <G.Pane area="main" label="Sơ đồ">
      {compact ? <G.PaneSection><G.Fragment reason="a graph is the whole of its pane"><KnowledgeGraph compact nodes={SAMPLE_NODES.slice(0, 5)} edges={SAMPLE_EDGES.slice(0, 2)} bounds={SAMPLE_BOUNDS} labels={LABELS} /></G.Fragment></G.PaneSection>
        : <G.Fragment reason="a graph is the whole of its pane"><KnowledgeGraph nodes={SAMPLE_NODES} edges={SAMPLE_EDGES} bounds={SAMPLE_BOUNDS} labels={LABELS} /></G.Fragment>}
    </G.Pane>
  </G.PaneGrid>
);

const LABELS = { graph: 'Sơ đồ ghi chú', zoomIn: 'Phóng to', zoomOut: 'Thu nhỏ', fit: 'Vừa khung', settings: 'Cài đặt', filters: 'Lọc', groups: 'Nhóm', display: 'Hiển thị', forces: 'Lực', search: 'Tìm', showLabels: 'Hiện tên', showArrows: 'Hiện mũi tên', nodeSize: 'Cỡ nút', repel: 'Lực đẩy', linkDistance: 'Khoảng cách', centre: 'Hướng tâm', minimap: 'Bản đồ thu nhỏ' } as unknown as Parameters<typeof KnowledgeGraph>[0]['labels'];

export const Notes: Story = { render: () => <div style={{ blockSize: '40rem', display: 'flex', flexDirection: 'column' }}><GraphPane /></div> };
export const NotesCompact: Story = { render: () => <GraphPane compact /> };

export const NotesPage: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <G.Page chrome="panes">
      <G.PaneGrid label="Sổ tay" areas={['main']}><G.Pane area="main" label="Sơ đồ"><G.Fragment reason="a graph is the whole of its pane"><KnowledgeGraph nodes={SAMPLE_NODES} edges={SAMPLE_EDGES} bounds={SAMPLE_BOUNDS} labels={LABELS} /></G.Fragment></G.Pane></G.PaneGrid>
    </G.Page>
  ),
};

const names = ['Người mượn', 'Phiếu mượn', 'Dòng phiếu', 'Quyển sách', 'Giá sách'];
const entities: readonly ErdEntity[] = names.map((label) => ({ id: label, label, count: '120 bản ghi', fields: ['Tên', 'Ngày lập', 'Liên kết'].map((field) => ({ id: field, label: field, type: 'Văn bản' })) }));
const link = (source: string, target: string): ErdRelation => ({ source, field: 'Liên kết', target });
const relations: readonly ErdRelation[] = [link('Phiếu mượn', 'Người mượn'), link('Dòng phiếu', 'Phiếu mượn'), link('Quyển sách', 'Giá sách')];

export const Records: Story = {
  render: () => (
    <div style={{ blockSize: '40rem', display: 'flex', flexDirection: 'column' }}>
      <G.PaneGrid label="Dữ liệu" areas={['main']}>
        <G.Pane area="main" label="Dữ liệu"><G.Fragment reason="a graph is the whole of its pane"><ErdMap label="Sơ đồ dữ liệu" entities={entities} relations={relations} /></G.Fragment></G.Pane>
      </G.PaneGrid>
    </div>
  ),
};

export const RecordsPage: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <G.Page chrome="panes">
      <G.PaneGrid label="Dữ liệu" areas={['main']}><G.Pane area="main" label="Dữ liệu"><G.PaneSection><ErdMap label="Sơ đồ dữ liệu" entities={entities} relations={relations} /></G.PaneSection></G.Pane></G.PaneGrid>
    </G.Page>
  ),
};

export const Document: Story = {
  render: () => <G.Markdown source={'Đoạn mở đầu của bản hướng dẫn cho quầy.\n\n## Khi người mượn đến lấy sách\n\nKiểm tra phiếu rồi giao sách.\n\n### Khi phiếu đã quá hạn\n\nNhắc người mượn và ghi lại ngày.\n\n- Một dòng\n- Hai dòng'} />,
};

type Book = G.DataTableRow & { readonly name: string; readonly count: string };
const BOOKS: ReadonlyArray<Book> = [{ id: '1', name: 'Sổ tay làm vườn', count: '12' }, { id: '2', name: 'Bếp nhà ngày mưa', count: '7' }];
const BOOK_COLUMNS: ReadonlyArray<G.DataTableColumn<Book>> = [{ id: 'name', label: 'Tên sách', isRowHeader: true, allowsSorting: true }, { id: 'count', label: 'Số lượt mượn', allowsSorting: true, isNumeric: true }];
const Sorted = () => {
  const [sort, setSort] = useState<G.DataTableSort>({ columnId: 'name', direction: 'ascending' });
  return <G.DataTable label="Sách" sort={sort} onSortChange={setSort} columns={BOOK_COLUMNS} rows={BOOKS} renderCell={(row, column) => row[column as keyof Book] as string} emptyContent="Trống" />;
};
export const SortedTable: Story = { render: () => <Sorted /> };

const ROWS = [{ id: '1', title: 'Sổ tay làm vườn trên sân thượng', description: 'Còn hai quyển', onPress: noop }];
export const InDrawer: Story = {
  render: () => (
    <G.PaneGrid label="Sách" areas={['main']}>
      <G.Pane area="main" label="Sách">
        <G.PaneSection><G.Section kind="list" ariaLabel="Sách" items={ROWS} empty={<G.EmptyNotice message="Trống" />} /></G.PaneSection>
        <G.PaneSection>
          <G.Drawer isOpen onOpenChange={noop} title="Sách đang mượn" closeLabel="Đóng"><G.Section kind="list" ariaLabel="Đang mượn" items={ROWS} empty={<G.EmptyNotice message="Trống" />} /></G.Drawer>
        </G.PaneSection>
      </G.Pane>
    </G.PaneGrid>
  ),
};
