import { createElement } from 'react';
import type { FileTreeNode, RibbonItem } from '../common/index.js';
import { TablerBell, TablerDatabase, TablerFileText, TablerFolder, TablerHash, TablerLink, TablerSearch } from '../core/leaf/Icon/tabler.js';
import { SettingsGlyph } from './fixtures.js';
import type { GraphViewEdge, GraphViewLabels, GraphViewNode } from '../core/ext/graph/index.js';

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

