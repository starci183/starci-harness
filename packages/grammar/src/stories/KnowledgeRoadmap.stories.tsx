import type { Meta, StoryObj } from '@storybook/react-vite';
import { KnowledgeMap, type KnowledgeCluster, type KnowledgeItem, type KnowledgeLegendItem, type KnowledgeLink, type KnowledgeMapProps } from '../core/ext/graph/index.js';
import '../core/ext/graph/styles.css';

/**
 * KNOWLEDGE MAP AS A LEARNING ROADMAP (0.64.12). The same `KnowledgeMap` draws a course: its clusters are the parts of the course, a `concept` bubble
 * (filled in a deeper wash) is an idea to learn and a `pattern` bubble (a double ring) a way of putting concepts to work, and a `directed` link is a
 * `requires` edge, drawn with the graphs' open arrowhead whose point stands on the rim of the lesson it leads to: learn `from` before `to`. A ready
 * lesson carries the done mark; a lesson not written yet is `state: "stale"` (the not-run mark) and `disabled` (the muted ink, no click, no Tab stop,
 * its name card on hover). The family and light or dark come from the Storybook toolbar. A knowledge base's `document` and `fact` bubbles and their
 * undirected lines are unchanged (the ext demo, `npm run ext:demo`).
 *
 * READABLE ROADMAP (0.64.13). A roadmap passes `showNames` (each lesson's name under its bubble, one caption line cut with an ellipsis, the layout keeping
 * its room) and `linesOn="focus"` (no line at rest; pointing at, focusing or tapping a lesson draws only its prerequisites in and its dependents out and
 * dims the rest; on touch the first tap focuses, the second opens). A `requires` arrow never pulls a lesson out of its part: only a source line and an
 * undirected link pull, so each part's name stands over its own lessons.
 */
const meta: Meta = { title: 'Navigation & Data/Knowledge map roadmap (0.64.13)', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

/** The words an app passes, in its own language. */
const WORDS = {
  zoomLabels: { zoomIn: 'Phóng to', zoomOut: 'Thu nhỏ', fit: 'Vừa khung' },
  kindLabels: { concept: 'Khái niệm', pattern: 'Mẫu thiết kế' },
  stateLabels: { ready: 'Đã có bài', stale: 'Sắp ra mắt' },
  weightLabel: (weight: number): string => `${String(weight)} phút đọc`,
  emptyLabel: 'Chưa có bài học nào',
  onOpen: (id: string): void => {
    Object.assign(window, { roadmapOpened: id });
  },
} satisfies Partial<KnowledgeMapProps>;

const LEGEND: KnowledgeLegendItem[] = [
  { label: 'Khái niệm', kind: 'concept' },
  { label: 'Mẫu thiết kế', kind: 'pattern' },
  { label: 'Học bài trước rồi mới tới bài sau', directed: true },
  { label: 'Đã có bài', state: 'ready' },
  { label: 'Sắp ra mắt', state: 'stale' },
];

const CLUSTERS: KnowledgeCluster[] = [
  { id: 'http', name: 'Frontend gọi backend' },
  { id: 'data', name: 'Dữ liệu đơn hàng' },
  { id: 'ops', name: 'Thanh toán và vận hành' },
];

/** Ten lessons: concepts and patterns, a few not written yet (stale and disabled). */
const ITEMS: KnowledgeItem[] = [
  { id: 'request', name: 'Request và response', kind: 'concept', clusterId: 'http', weight: 12, state: 'ready' },
  { id: 'rest', name: 'Thiết kế API REST cho đơn hàng', kind: 'concept', clusterId: 'http', weight: 18, state: 'ready' },
  { id: 'auth', name: 'Xác thực bằng token', kind: 'concept', clusterId: 'http', weight: 15, state: 'ready' },
  { id: 'bff', name: 'Backend for frontend', kind: 'pattern', clusterId: 'http', weight: 20, state: 'stale', disabled: true },
  { id: 'schema', name: 'Bảng và khoá trong cơ sở dữ liệu', kind: 'concept', clusterId: 'data', weight: 16, state: 'ready' },
  { id: 'tx', name: 'Transaction khi tạo đơn hàng', kind: 'concept', clusterId: 'data', weight: 22, state: 'ready' },
  { id: 'cache', name: 'Cache-aside cho bảng giá', kind: 'pattern', clusterId: 'data', weight: 19, state: 'stale', disabled: true },
  { id: 'idem', name: 'Idempotency key cho thanh toán', kind: 'pattern', clusterId: 'ops', weight: 24, state: 'ready' },
  { id: 'queue', name: 'Hàng đợi gửi email xác nhận đơn', kind: 'concept', clusterId: 'ops', weight: 14, state: 'stale', disabled: true },
  { id: 'outbox', name: 'Outbox: ghi đơn và phát sự kiện cùng lúc', kind: 'pattern', clusterId: 'ops', weight: 26, state: 'stale', disabled: true },
];

/** The `requires` edges: each one reads "learn `from` before `to`". */
const REQUIRES: KnowledgeLink[] = [
  { from: 'request', to: 'rest', directed: true },
  { from: 'request', to: 'auth', directed: true },
  { from: 'rest', to: 'bff', directed: true },
  { from: 'auth', to: 'bff', directed: true },
  { from: 'schema', to: 'tx', directed: true },
  { from: 'tx', to: 'cache', directed: true },
  { from: 'rest', to: 'idem', directed: true },
  { from: 'tx', to: 'idem', directed: true },
  { from: 'tx', to: 'outbox', directed: true },
  { from: 'queue', to: 'outbox', directed: true },
];

/** The map fills its region: give the panel a height, about 70vh on a page. */
const Frame = ({ children }: { readonly children: React.ReactNode }) => <div style={{ display: 'flex', flexDirection: 'column', blockSize: 560, maxInlineSize: 960 }}>{children}</div>;

/**
 * A small course: three parts, ten lessons, `requires` arrows (several across parts), four lessons coming soon (muted, not opened). Each lesson's name
 * stands under it (`showNames`); no line is drawn until a lesson is pointed at, focused with Tab or tapped (`linesOn="focus"`): then only its arrows in
 * and out, the other lessons dimmed. Tap a lesson once to see its arrows and card, again to open it; a muted one shows them and never opens.
 */
export const Roadmap: Story = {
  render: () => (
    <Frame>
      <KnowledgeMap label="Lộ trình học" clusters={CLUSTERS} items={ITEMS} links={REQUIRES} legend={LEGEND} focusId="tx" showNames linesOn="focus" {...WORDS} />
    </Frame>
  ),
};

/** The same course as today's default draws it: every arrow at rest and names in the name card only, beside `Roadmap` to read the two apart. */
export const RoadmapAllLines: Story = {
  render: () => (
    <Frame>
      <KnowledgeMap label="Lộ trình học, mọi đường nối" clusters={CLUSTERS} items={ITEMS} links={REQUIRES} legend={LEGEND} focusId="tx" {...WORDS} />
    </Frame>
  ),
};

/**
 * How a line's ends are read: an undirected link has no head (`a`–`b`), a directed one a head at `to` (from `c` to `d`), a pair given both ways and both
 * directed a head at each end (`e` and `f`), and a pair given once directed and once not one head only (from `g` to `h`).
 */
export const LinkEnds: Story = {
  render: () => (
    <Frame>
      <KnowledgeMap
        label="Các đầu của một đường nối"
        clusters={[{ id: 'one', name: 'Không hướng và một hướng' }, { id: 'two', name: 'Hai chiều' }]}
        items={[
          { id: 'a', name: 'Không hướng: A', kind: 'concept', clusterId: 'one', weight: 10 },
          { id: 'b', name: 'Không hướng: B', kind: 'concept', clusterId: 'one', weight: 10 },
          { id: 'c', name: 'Học trước: C', kind: 'concept', clusterId: 'one', weight: 10, state: 'ready' },
          { id: 'd', name: 'Học sau: D', kind: 'pattern', clusterId: 'one', weight: 10, state: 'ready' },
          { id: 'e', name: 'Hai chiều: E', kind: 'pattern', clusterId: 'two', weight: 10 },
          { id: 'f', name: 'Hai chiều: F', kind: 'pattern', clusterId: 'two', weight: 10 },
          { id: 'g', name: 'Một hướng, một không: G', kind: 'concept', clusterId: 'two', weight: 10 },
          { id: 'h', name: 'Một hướng, một không: H', kind: 'concept', clusterId: 'two', weight: 10, state: 'stale', disabled: true },
        ]}
        links={[
          { from: 'a', to: 'b' },
          { from: 'c', to: 'd', directed: true },
          { from: 'e', to: 'f', directed: true },
          { from: 'f', to: 'e', directed: true },
          { from: 'g', to: 'h', directed: true },
          { from: 'h', to: 'g' },
        ]}
        legend={[
          { label: 'Khái niệm', kind: 'concept' },
          { label: 'Mẫu thiết kế', kind: 'pattern' },
          { label: 'Liên quan', source: true },
          { label: 'Học trước rồi mới tới', directed: true },
        ]}
        {...WORDS}
      />
    </Frame>
  ),
};

/** Every kind side by side on one map, so the four bubble looks and their legend swatches read apart: document, fact, concept, pattern. */
export const AllKinds: Story = {
  render: () => (
    <Frame>
      <KnowledgeMap
        label="Bốn loại bong bóng"
        clusters={[{ id: 'base', name: 'Kho kiến thức' }, { id: 'road', name: 'Lộ trình học' }]}
        items={[
          { id: 'doc', name: 'Tài liệu: bảng giá quý 4', kind: 'document', clusterId: 'base', weight: 30, state: 'ready' },
          { id: 'fact', name: 'Dữ kiện: gói Cơ bản 1,2 triệu', kind: 'fact', clusterId: 'base', weight: 18, sourceId: 'doc', state: 'ready' },
          { id: 'concept', name: 'Khái niệm: transaction', kind: 'concept', clusterId: 'road', weight: 30, state: 'ready' },
          { id: 'pattern', name: 'Mẫu thiết kế: outbox', kind: 'pattern', clusterId: 'road', weight: 18, state: 'stale', disabled: true },
        ]}
        links={[{ from: 'concept', to: 'pattern', directed: true }]}
        legend={[
          { label: 'Tài liệu', kind: 'document' },
          { label: 'Dữ kiện', kind: 'fact' },
          { label: 'Khái niệm', kind: 'concept' },
          { label: 'Mẫu thiết kế', kind: 'pattern' },
          { label: 'Dữ kiện đọc từ tài liệu', source: true },
          { label: 'Học trước rồi mới tới', directed: true },
        ]}
        {...WORDS}
        kindLabels={{ document: 'Tài liệu', fact: 'Dữ kiện', concept: 'Khái niệm', pattern: 'Mẫu thiết kế' }}
      />
    </Frame>
  ),
};
