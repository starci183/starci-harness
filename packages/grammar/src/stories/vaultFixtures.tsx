import { createElement } from 'react';
import type { FileTreeNode, RibbonItem } from '../common/index.js';
import { TablerBell, TablerDatabase, TablerFileText, TablerFolder, TablerHash, TablerLink, TablerSearch } from '../core/leaf/Icon/tabler.js';
import { SettingsGlyph } from './fixtures.js';
import { KNOWLEDGE_GRAPH_BOX, type GraphViewEdge, type GraphViewLabels, type GraphViewNode, type KnowledgeGraphNode } from '../core/ext/graph/index.js';

/** Tabler `affiliate`-like glyph for the graph place (an app takes its own from @tabler/icons-react). */
export const GraphGlyph = (props: Record<string, unknown>) =>
  createElement('svg', { ...props, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' },
    createElement('path', { d: 'M5.931 6.936l1.275 4.249m5.607 5.609l4.251 1.275' }),
    createElement('path', { d: 'M11.683 12.317l5.759 -5.759' }),
    createElement('path', { d: 'M4 5.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0' }),
    createElement('path', { d: 'M17 5.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0' }),
    createElement('path', { d: 'M17 18.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0' }),
    createElement('path', { d: 'M4 15.5a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0 -9 0' }));

/** A glyph as an app passes it to a vault part: a node at the control size. */
export const glyph = (source: (props: Record<string, unknown>) => unknown) => createElement(source as never, { width: '100%', height: '100%', 'aria-hidden': true });

/** The ribbon of a vault: files, search, graph, tags; settings at the foot. */
export const RIBBON: readonly RibbonItem[] = [
  { id: 'files', icon: glyph(TablerFolder), label: 'Tệp' },
  { id: 'search', icon: glyph(TablerSearch), label: 'Tìm kiếm' },
  { id: 'graph', icon: glyph(GraphGlyph), label: 'Đồ thị' },
  { id: 'tags', icon: glyph(TablerHash), label: 'Thẻ' },
  { id: 'inbox', icon: glyph(TablerBell), label: 'Ghi chú đọc lỗi', badge: 2, tone: 'danger' },
];
export const RIBBON_BOTTOM: readonly RibbonItem[] = [{ id: 'settings', icon: glyph(SettingsGlyph), label: 'Cài đặt kho' }];

/** The tree of a spa's knowledge vault: folders of notes, records beside them, one note whose read failed. */
export const TREE: readonly FileTreeNode[] = [
  {
    id: 'f-services',
    name: 'Dịch vụ',
    kind: 'folder',
    hint: '4',
    children: [
      { id: 'n-price', name: 'Bảng giá dịch vụ', kind: 'note' },
      { id: 'n-facial', name: 'Quy trình chăm sóc da mặt', kind: 'note' },
      { id: 'r-facial', name: 'Facial cơ bản', kind: 'record', hint: 'Dịch vụ' },
      { id: 'r-massage', name: 'Massage đá nóng 90 phút', kind: 'record', hint: 'Dịch vụ' },
    ],
  },
  {
    id: 'f-customers',
    name: 'Khách hàng',
    kind: 'folder',
    children: [
      { id: 'n-vip', name: 'Chính sách khách hàng thân thiết', kind: 'note' },
      { id: 'n-broken', name: 'Phản hồi tháng 11', kind: 'note', tone: 'danger', hint: 'lỗi đọc' },
      { id: 'f-archive', name: 'Lưu trữ', kind: 'folder', children: [{ id: 'n-old', name: 'Bảng giá 2025 (cũ)', kind: 'note' }] },
    ],
  },
  { id: 'n-welcome', name: 'Bắt đầu từ đây', kind: 'note' },
];

/** A flat list of every note and record, for the quick switcher. */
export const SWITCHER_ITEMS = [
  { id: 'n-price', label: 'Bảng giá dịch vụ', hint: 'Dịch vụ', group: 'Ghi chú', icon: glyph(TablerFileText) },
  { id: 'n-facial', label: 'Quy trình chăm sóc da mặt', hint: 'Dịch vụ', group: 'Ghi chú', icon: glyph(TablerFileText) },
  { id: 'n-vip', label: 'Chính sách khách hàng thân thiết', hint: 'Khách hàng', group: 'Ghi chú', icon: glyph(TablerFileText) },
  { id: 'n-welcome', label: 'Bắt đầu từ đây', group: 'Ghi chú', icon: glyph(TablerFileText) },
  { id: 'r-facial', label: 'Facial cơ bản', hint: 'Dịch vụ', group: 'Bản ghi', icon: glyph(TablerDatabase) },
  { id: 'r-massage', label: 'Massage đá nóng 90 phút', hint: 'Dịch vụ', group: 'Bản ghi', icon: glyph(TablerDatabase) },
] as const;

export const COMMANDS = [
  { id: 'new-note', label: 'Tạo ghi chú mới', hint: 'Ctrl N', icon: glyph(TablerFileText) },
  { id: 'open-graph', label: 'Mở đồ thị', hint: 'Ctrl G', icon: glyph(GraphGlyph) },
  { id: 'toggle-left', label: 'Ẩn hoặc hiện thanh tệp' },
  { id: 'copy-link', label: 'Sao chép liên kết tới ghi chú', icon: glyph(TablerLink) },
] as const;

/** The note the stories edit: front matter, headings, a callout, links to a note and a record, tags, a task list. */
export const NOTE_TEXT = `---
loai: bang-gia
cap-nhat: 2026-12-01
the: [dich-vu, gia]
---
# Bảng giá dịch vụ

Giá áp dụng từ **01/12/2026** cho mọi chi nhánh. Xem thêm [[doc:7f3c2a10-1b2c-4d5e-8f90-123456789abc|Chính sách khách hàng thân thiết]] và [[Quy trình chăm sóc da mặt]].

## Chăm sóc da

- @[record:service/4b1e9c2d-0000-4000-8000-000000000001|Facial cơ bản]: 450.000đ, *60 phút*
- Massage đá nóng: 690.000đ
- [[Combo cuối tuần]] chưa có ghi chú

> [!tip] Mẹo tư vấn
> Khách lần đầu nên thử \`Facial cơ bản\` trước khi mua liệu trình.

> [!warning]
> Giá chưa gồm VAT.

### Việc cần làm

- [ ] Cập nhật giá combo #gia #dich-vu/combo
- [x] Gửi bảng giá cho lễ tân

---

Câu hỏi thường gặp nằm ở ~~ghi chú cũ~~ [[doc:9a8b7c6d-1111-4222-8333-444455556666|Bắt đầu từ đây]].
`;

/** The titles a `[[Title]]` link may name: "Combo cuối tuần" has no note yet. */
export const TITLES = new Set(['Quy trình chăm sóc da mặt', 'Bảng giá dịch vụ', 'Bắt đầu từ đây']);

/** A graph the server laid out: places given, labels cut, no overlap. */
export const GRAPH_NODES: readonly GraphViewNode[] = [
  { id: 'n-price', kind: 'note', label: 'Bảng giá dịch vụ', radius: 10, x: 0, y: 0, isCurrent: true, tags: ['gia', 'dich-vu'], path: 'Dịch vụ' },
  { id: 'n-facial', kind: 'note', label: 'Quy trình chăm sóc da mặt', radius: 7, x: -150, y: -80, tags: ['dich-vu'], path: 'Dịch vụ' },
  { id: 'n-vip', kind: 'note', label: 'Chính sách khách hàng thân…', radius: 8, x: 160, y: -90, tags: ['khach-hang'], path: 'Khách hàng' },
  { id: 'n-welcome', kind: 'note', label: 'Bắt đầu từ đây', radius: 6, x: 180, y: 90, path: '' },
  { id: 'n-broken', kind: 'note', label: 'Phản hồi tháng 11', radius: 5, x: 300, y: 10, tone: 'danger', path: 'Khách hàng' },
  { id: 'r-facial', kind: 'record', label: 'Facial cơ bản', radius: 7, x: -120, y: 110, path: 'Dịch vụ' },
  { id: 'r-massage', kind: 'record', label: 'Massage đá nóng 90 phút', radius: 7, x: 10, y: 160, path: 'Dịch vụ' },
  { id: 'file-pdf', kind: 'file', label: 'bang-gia-2026.pdf', radius: 4, x: -260, y: 20, path: 'Dịch vụ' },
  { id: 'n-old', kind: 'note', label: 'Bảng giá 2025 (cũ)', radius: 5, x: -280, y: -150, tags: ['gia'], path: 'Khách hàng/Lưu trữ' },
];
export const GRAPH_EDGES: readonly GraphViewEdge[] = [
  { source: 'n-price', target: 'n-facial' },
  { source: 'n-price', target: 'n-vip' },
  { source: 'n-price', target: 'r-facial' },
  { source: 'n-price', target: 'r-massage' },
  { source: 'n-price', target: 'n-welcome' },
  { source: 'n-facial', target: 'r-facial' },
  { source: 'n-vip', target: 'n-welcome' },
  { source: 'file-pdf', target: 'n-price' },
];
export const GRAPH_BOUNDS = { left: -340, top: -170, width: 720, height: 370 };

export const GRAPH_LABELS: GraphViewLabels = {
  graph: 'Đồ thị ghi chú',
  zoomIn: 'Phóng to',
  zoomOut: 'Thu nhỏ',
  fit: 'Vừa khung',
  settings: 'Cài đặt đồ thị',
  filters: 'Lọc',
  groups: 'Nhóm màu',
  display: 'Hiển thị',
  forces: 'Lực',
  search: 'Tìm trong đồ thị',
  showRecords: 'Hiện bản ghi',
  showFiles: 'Hiện tệp đính kèm',
  showOrphans: 'Hiện ghi chú không liên kết',
  tagFilter: 'Lọc theo thẻ',
  groupQuery: 'path:, tag: hoặc từ khoá',
  addGroup: 'Thêm nhóm',
  removeGroup: 'Xoá nhóm',
  colours: { accent: 'Tím', info: 'Xanh dương', success: 'Xanh lá', warning: 'Vàng', danger: 'Đỏ' },
  showLabels: 'Hiện tên',
  showArrows: 'Hiện mũi tên',
  nodeSize: 'Cỡ nút',
  labelZoom: 'Ẩn tên khi thu nhỏ dưới',
  repel: 'Lực đẩy',
  linkDistance: 'Độ dài liên kết',
  centre: 'Lực hút về tâm',
};


/** The knowledge graph of a spa, as its server lays it out: every box sized by the box rule (KNOWLEDGE_GRAPH_BOX), centres on two ellipses round the open note, no box over another. */
const KNOWLEDGE_ITEMS: readonly (Pick<KnowledgeGraphNode, 'id' | 'kind' | 'label'> & Partial<Pick<KnowledgeGraphNode, 'tags' | 'path' | 'tone' | 'isCurrent'>>)[] = [
  { id: 'k-services', kind: 'note', label: 'Dịch vụ của spa', isCurrent: true, tags: ['dich-vu'], path: 'Dịch vụ' },
  { id: 'k-price', kind: 'note', label: 'Bảng giá dịch vụ 2026', tags: ['gia'], path: 'Dịch vụ' },
  { id: 'k-facial', kind: 'note', label: 'Quy trình chăm sóc da mặt', tags: ['dich-vu'], path: 'Dịch vụ/Quy trình' },
  { id: 'k-vip', kind: 'note', label: 'Chính sách khách hàng thân thiết', tags: ['khach-hang'], path: 'Khách hàng' },
  { id: 'r-facial-deep', kind: 'record', label: 'Facial cấp ẩm chuyên sâu', path: 'Dịch vụ' },
  { id: 'r-massage', kind: 'record', label: 'Massage đá nóng 90 phút', path: 'Dịch vụ' },
  { id: 'k-staff', kind: 'note', label: 'Lịch làm việc kỹ thuật viên', path: 'Nhân sự' },
  { id: 'k-welcome', kind: 'note', label: 'Bắt đầu từ đây', path: '' },
  { id: 'r-acne', kind: 'record', label: 'Trị mụn chuẩn y khoa', path: 'Dịch vụ' },
  { id: 'r-body', kind: 'record', label: 'Tắm trắng toàn thân', path: 'Dịch vụ' },
  { id: 'r-nail', kind: 'record', label: 'Sơn gel', path: 'Dịch vụ' },
  { id: 'k-combo', kind: 'note', label: 'Combo cuối tuần', tags: ['gia'], path: 'Dịch vụ' },
  { id: 'k-feedback', kind: 'note', label: 'Phản hồi tháng 11', tone: 'danger', path: 'Khách hàng' },
  { id: 'k-booking', kind: 'note', label: 'Quy định đặt lịch và huỷ lịch', path: 'Vận hành' },
  { id: 'k-hygiene', kind: 'note', label: 'Tiêu chuẩn vệ sinh dụng cụ', path: 'Vận hành' },
  { id: 'r-mai', kind: 'record', label: 'Chị Mai - khách VIP', path: 'Khách hàng' },
  { id: 'r-lan', kind: 'record', label: 'Lan Anh', path: 'Khách hàng' },
  { id: 'f-price-pdf', kind: 'file', label: 'bang-gia-2026.pdf', path: 'Dịch vụ' },
  { id: 'f-menu', kind: 'file', label: 'menu-spa.png', path: 'Dịch vụ' },
  { id: 'k-products', kind: 'note', label: 'Mỹ phẩm đang dùng', path: 'Kho' },
  { id: 'r-serum', kind: 'record', label: 'Serum B5 phục hồi', path: 'Kho' },
  { id: 'k-training', kind: 'note', label: 'Đào tạo nhân viên mới', path: 'Nhân sự' },
  { id: 'k-old', kind: 'note', label: 'Bảng giá 2025 (cũ)', tags: ['gia'], path: 'Lưu trữ' },
  { id: 'k-faq', kind: 'note', label: 'Câu hỏi thường gặp', path: '' },
  { id: 'k-marketing', kind: 'note', label: 'Kế hoạch khuyến mãi Tết', tags: ['khach-hang'], path: 'Marketing' },
];

/** The box rule a server applies: padding 8 + icon + gap + text-sm title (about 8px a letter), at most 200 wide; note 32 tall, chips 28. */
const boxOf = (kind: KnowledgeGraphNode['kind'], label: string) => {
  const rule = KNOWLEDGE_GRAPH_BOX[kind];
  return { width: Math.max(rule.minWidth, Math.min(200, Math.ceil(rule.padding * 2 + rule.icon + rule.gap + label.length * 8))), height: rule.minHeight };
};

/** Two ellipses round the open note: 8 on the inner, the rest on the outer (wide enough that no two boxes meet). */
export const KNOWLEDGE_NODES: readonly KnowledgeGraphNode[] = KNOWLEDGE_ITEMS.map((item, index) => {
  const box = boxOf(item.kind, item.label);
  if (index === 0) return { ...item, ...box, x: 0, y: 0 };
  const inner = index <= 8;
  const count = inner ? 8 : KNOWLEDGE_ITEMS.length - 9;
  const at = inner ? index - 1 : index - 9;
  const angle = (at / count) * Math.PI * 2 + (inner ? Math.PI / 8 : 0);
  const [rx, ry] = inner ? [300, 150] : [620, 300];
  return { ...item, ...box, x: Math.round(Math.cos(angle) * rx), y: Math.round(Math.sin(angle) * ry) };
});

export const KNOWLEDGE_EDGES: readonly GraphViewEdge[] = [
  ['k-services', 'k-price'], ['k-services', 'k-facial'], ['k-services', 'r-facial-deep'], ['k-services', 'r-massage'], ['k-services', 'k-vip'],
  ['k-services', 'k-staff'], ['k-services', 'k-welcome'], ['k-services', 'r-acne'], ['k-price', 'r-body'], ['k-price', 'r-nail'], ['k-price', 'k-combo'],
  ['k-price', 'f-price-pdf'], ['k-price', 'k-old'], ['k-vip', 'k-feedback'], ['k-vip', 'r-mai'], ['k-vip', 'r-lan'], ['k-vip', 'k-marketing'],
  ['k-staff', 'k-training'], ['k-staff', 'k-booking'], ['k-facial', 'k-hygiene'], ['k-facial', 'k-products'], ['k-products', 'r-serum'],
  ['k-welcome', 'k-faq'], ['k-welcome', 'f-menu'], ['r-facial-deep', 'r-serum'],
].map(([source = '', target = '']) => ({ source, target }));

/** The box of the whole layout, the boxes included. */
export const KNOWLEDGE_BOUNDS = (() => {
  const left = Math.min(...KNOWLEDGE_NODES.map((node) => node.x - node.width / 2));
  const top = Math.min(...KNOWLEDGE_NODES.map((node) => node.y - node.height / 2));
  const right = Math.max(...KNOWLEDGE_NODES.map((node) => node.x + node.width / 2));
  const bottom = Math.max(...KNOWLEDGE_NODES.map((node) => node.y + node.height / 2));
  return { left, top, width: right - left, height: bottom - top };
})();

/** The local graph of the open note: it and its neighbours, laid out small. */
export const LOCAL_NODES: readonly KnowledgeGraphNode[] = [
  { id: 'k-services', kind: 'note', label: 'Dịch vụ của spa', isCurrent: true, x: 0, y: 0, ...boxOf('note', 'Dịch vụ của spa') },
  { id: 'k-price', kind: 'note', label: 'Bảng giá dịch vụ 2026', x: -110, y: -90, ...boxOf('note', 'Bảng giá dịch vụ 2026') },
  { id: 'r-facial-deep', kind: 'record', label: 'Facial cấp ẩm chuyên sâu', x: 120, y: -90, ...boxOf('record', 'Facial cấp ẩm chuyên sâu') },
  { id: 'k-vip', kind: 'note', label: 'Chính sách khách hàng thân thiết', x: -120, y: 90, ...boxOf('note', 'Chính sách khách hàng thân thiết') },
  { id: 'r-massage', kind: 'record', label: 'Massage đá nóng 90 phút', x: 120, y: 90, ...boxOf('record', 'Massage đá nóng 90 phút') },
];
export const LOCAL_EDGES: readonly GraphViewEdge[] = LOCAL_NODES.slice(1).map((node) => ({ source: 'k-services', target: node.id }));
export const LOCAL_BOUNDS = { left: -230, top: -110, width: 460, height: 220 };
