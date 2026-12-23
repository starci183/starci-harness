import type { Meta, StoryObj } from '@storybook/react-vite';
import { KnowledgeMap, type KnowledgeCluster, type KnowledgeItem, type KnowledgeLegendItem, type KnowledgeMapProps } from '../core/ext/graph/index.js';
import '../core/ext/graph/styles.css';

/**
 * KNOWLEDGE MAP BY PLACE (0.64.41). When the app gives an item a `place` (its embedding projected to two dimensions), the map is laid out by place:
 * near meanings stand near each other, and each cluster (a topic) is a labelled REGION round its marks. A `document` is a rounded square, a `fact` a dot,
 * and a `question` (something customers asked that the knowledge does not answer) a ring in the danger tone, inside the topic it falls nearest. A topic
 * customers ask about with no document is a `danger` cluster: its region is outlined in danger and its `note` says why. A cluster's name (and its
 * region's ground) opens it through `onOpenCluster`; a mark opens through `onOpen`. The family and light or dark come from the Storybook toolbar.
 */
const meta: Meta = { title: 'Navigation & Data/Knowledge map by place (0.64.41)', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

/** The words an app passes, in its own language. */
const WORDS = {
  zoomLabels: { zoomIn: 'Phóng to', zoomOut: 'Thu nhỏ', fit: 'Vừa khung' },
  kindLabels: { document: 'Tài liệu', fact: 'Điều agent biết', question: 'Câu khách hỏi chưa có câu trả lời' },
  weightLabel: (weight: number): string => `dùng ${String(weight)} lần`,
  sourceLabel: 'Đọc từ',
  emptyLabel: 'Chưa có gì để vẽ',
  onOpen: (id: string): void => {
    Object.assign(window, { vectorMapOpened: id });
  },
  onOpenCluster: (id: string): void => {
    Object.assign(window, { vectorMapCluster: id });
  },
} satisfies Partial<KnowledgeMapProps>;

const LEGEND: KnowledgeLegendItem[] = [
  { label: 'Tài liệu', kind: 'document' },
  { label: 'Điều agent biết', kind: 'fact' },
  { label: 'Câu khách hỏi chưa có câu trả lời', kind: 'question' },
  { label: 'Đọc từ tài liệu', source: true },
];

const CLUSTERS: KnowledgeCluster[] = [
  { id: 'price', name: 'Sản phẩm và giá', tone: 'accent' },
  { id: 'ship', name: 'Giao hàng', tone: 'info' },
  { id: 'pay', name: 'Thanh toán và đặt cọc', tone: 'success' },
  { id: 'return', name: 'Đổi trả', tone: 'danger', note: 'khách hỏi 3 lần · chưa có tài liệu' },
];

/** Three topics with documents, facts read from them and a few open questions, placed as a projection would; one topic with only questions. */
const ITEMS: KnowledgeItem[] = [
  { id: 'd-price', name: 'Bảng giá 2026.pdf', kind: 'document', clusterId: 'price', weight: 40, place: { x: 0.1, y: 0.2 } },
  { id: 'f-rose', name: 'Bó hồng 20 bông giá 450.000đ', kind: 'fact', clusterId: 'price', weight: 22, sourceId: 'd-price', place: { x: 0.15, y: 0.1 } },
  { id: 'f-tulip', name: 'Tulip chỉ có từ tháng 11 đến tháng 3', kind: 'fact', clusterId: 'price', weight: 9, sourceId: 'd-price', place: { x: 0.02, y: 0.28 } },
  { id: 'f-vat', name: 'Giá đã gồm VAT', kind: 'fact', clusterId: 'price', weight: 14, sourceId: 'd-price', place: { x: 0.2, y: 0.3 } },
  { id: 'q-price', name: 'Hoa cưới trọn gói bao nhiêu?', kind: 'question', clusterId: 'price', weight: 4, place: { x: 0.24, y: 0.16 } },
  { id: 'd-ship', name: 'Chính sách giao hàng.md', kind: 'document', clusterId: 'ship', weight: 28, place: { x: 0.7, y: 0.15 } },
  { id: 'f-free', name: 'Miễn phí giao trong nội thành từ 500.000đ', kind: 'fact', clusterId: 'ship', weight: 18, sourceId: 'd-ship', place: { x: 0.78, y: 0.08 } },
  { id: 'f-time', name: 'Giao trong 2 giờ', kind: 'fact', clusterId: 'ship', weight: 12, sourceId: 'd-ship', place: { x: 0.66, y: 0.26 } },
  { id: 'q-ship', name: 'Có giao đi Đà Lạt không?', kind: 'question', clusterId: 'ship', weight: 2, place: { x: 0.84, y: 0.22 } },
  { id: 'd-pay', name: 'Đặt cọc và thanh toán.docx', kind: 'document', clusterId: 'pay', weight: 20, place: { x: 0.4, y: 0.75 } },
  { id: 'f-deposit', name: 'Đơn trên 2 triệu đặt cọc 30%', kind: 'fact', clusterId: 'pay', weight: 16, sourceId: 'd-pay', place: { x: 0.46, y: 0.68 } },
  { id: 'f-bank', name: 'Nhận chuyển khoản và thẻ', kind: 'fact', clusterId: 'pay', weight: 7, sourceId: 'd-pay', place: { x: 0.34, y: 0.84 } },
  { id: 'q-return-1', name: 'Hoa héo có được đổi không?', kind: 'question', clusterId: 'return', weight: 3, place: { x: 0.9, y: 0.8 } },
  { id: 'q-return-2', name: 'Đổi màu giấy gói sau khi đặt được không?', kind: 'question', clusterId: 'return', weight: 1, place: { x: 0.95, y: 0.9 } },
];

/** The map fills its region: give the panel a height, about 70vh on a page. */
const Frame = ({ children }: { readonly children: React.ReactNode }) => <div style={{ display: 'flex', flexDirection: 'column', blockSize: 600, maxInlineSize: 1040 }}>{children}</div>;

/** A shop's knowledge by meaning: four topic regions, squares for documents, dots for facts, red rings for open questions, one topic with no document outlined in danger. */
export const ByPlace: Story = {
  render: () => (
    <Frame>
      <KnowledgeMap label="Bản đồ kiến thức" clusters={CLUSTERS} items={ITEMS} legend={LEGEND} {...WORDS} />
    </Frame>
  ),
};

/** The same marks in the force layout (no `place`): squares, dots and rings keep their look, the clusters stand on a grid with their names as pills. */
export const ShapesInForceLayout: Story = {
  render: () => (
    <Frame>
      <KnowledgeMap label="Bản đồ kiến thức, không có vị trí" clusters={CLUSTERS} items={ITEMS.map(({ place: _place, ...item }) => item)} legend={LEGEND} {...WORDS} />
    </Frame>
  ),
};

/**
 * Short cluster names are never cut. On a phone the panel grows (its host gives no fixed height) until the whole map stands in the canvas at a readable zoom.
 */
export const ShortNamesAndPhone: Story = {
  render: () => (
    <div style={{ display: 'flex', flexDirection: 'column', minBlockSize: '24rem' }}>
      <KnowledgeMap label="Bản đồ kiến thức, tên ngắn" clusters={CLUSTERS.map((cluster, index) => ({ ...cluster, name: ['Giá', 'Giờ', 'Cọc', 'Đổi'][index] ?? cluster.name }))} items={ITEMS.map(({ place: _place, ...item }) => item)} legend={LEGEND} {...WORDS} />
    </div>
  ),
};
