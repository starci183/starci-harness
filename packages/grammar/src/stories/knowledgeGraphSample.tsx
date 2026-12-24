import type { GraphViewBounds, GraphViewEdge, KnowledgeGraphNode } from '../core/ext/graph/index.js';

/**
 * A sample knowledge graph as the NIVO server lays it out (0.64.53 story data): its 5 notes and the 10 services they link, each box sized by the server's box rule
 * (note 36 tall, chips 28, up to about 28 characters before the title is cut) and placed by its layout (no box overlaps another, no link runs through a box; mean
 * link about 200, 3 crossings). "Dịch vụ của spa" is the open note.
 */
export const SAMPLE_NODES: readonly KnowledgeGraphNode[] = [
  {"id": "doc:bang-gia.md", "kind": "note" as const, "label": "Dịch vụ của spa", "x": 307.8, "y": 230.3, "width": 166, "height": 36, "isCurrent": true},
  {"id": "doc:dat-lich.md", "kind": "note" as const, "label": "Giờ mở cửa, đặt lịch và huỷ lịch", "x": 546.5, "y": 219.2, "width": 264, "height": 36},
  {"id": "doc:gioi-thieu.md", "kind": "note" as const, "label": "Giới thiệu Hiền Mai Spa", "x": 290.9, "y": 111.2, "width": 227, "height": 36},
  {"id": "doc:hoi-dap.md", "kind": "note" as const, "label": "Câu hỏi khách hay hỏi", "x": 42.1, "y": 110.7, "width": 212, "height": 36},
  {"id": "doc:uu-dai.md", "kind": "note" as const, "label": "Combo và ưu đãi khách mới", "x": 563.7, "y": 116, "width": 242, "height": 36},
  {"id": "record:facial-co-ban", "kind": "record" as const, "label": "Facial cơ bản", "x": 180.9, "y": 181.3, "width": 141, "height": 28},
  {"id": "record:facial-cap-am", "kind": "record" as const, "label": "Facial cấp ẩm chuyên sâu", "x": 532, "y": 269.4, "width": 224, "height": 28},
  {"id": "record:cham-soc-da-mun", "kind": "record" as const, "label": "Chăm sóc da mụn", "x": 307.7, "y": 365.7, "width": 156, "height": 28},
  {"id": "record:tri-nam", "kind": "record" as const, "label": "Trị nám", "x": 121.3, "y": 232.6, "width": 95, "height": 28},
  {"id": "record:massage-co-vai-gay", "kind": "record" as const, "label": "Massage cổ vai gáy", "x": 207.8, "y": 284.9, "width": 179, "height": 28},
  {"id": "record:goi-dau-duong-sinh", "kind": "record" as const, "label": "Gội đầu dưỡng sinh", "x": 406, "y": 313.5, "width": 179, "height": 28},
  {"id": "record:combo-tri-nam-3-buoi", "kind": "record" as const, "label": "Combo trị nám 3 buổi", "x": 269.9, "y": 54.6, "width": 194, "height": 28},
  {"id": "record:combo-facial-goi-dau", "kind": "record" as const, "label": "Combo facial cơ bản + gội đầu dưỡng sinh", "x": 567.2, "y": 21.8, "width": 260, "height": 28},
  {"id": "record:combo-massage-goi-dau", "kind": "record" as const, "label": "Combo massage cổ vai gáy + gội đầu dưỡng sinh", "x": 700.1, "y": 164, "width": 260, "height": 28},
  {"id": "record:lieu-trinh-da-mun-5-buoi", "kind": "record" as const, "label": "Liệu trình da mụn 5 buổi", "x": 701.5, "y": 67.7, "width": 224, "height": 28}
];

export const SAMPLE_EDGES: readonly GraphViewEdge[] = [
  {"source": "doc:bang-gia.md", "target": "doc:uu-dai.md"},
  {"source": "doc:bang-gia.md", "target": "doc:dat-lich.md"},
  {"source": "doc:bang-gia.md", "target": "record:facial-co-ban"},
  {"source": "doc:bang-gia.md", "target": "record:facial-cap-am"},
  {"source": "doc:bang-gia.md", "target": "record:cham-soc-da-mun"},
  {"source": "doc:bang-gia.md", "target": "record:tri-nam"},
  {"source": "doc:bang-gia.md", "target": "record:massage-co-vai-gay"},
  {"source": "doc:bang-gia.md", "target": "record:goi-dau-duong-sinh"},
  {"source": "doc:dat-lich.md", "target": "doc:uu-dai.md"},
  {"source": "doc:gioi-thieu.md", "target": "doc:bang-gia.md"},
  {"source": "doc:gioi-thieu.md", "target": "doc:uu-dai.md"},
  {"source": "doc:gioi-thieu.md", "target": "doc:dat-lich.md"},
  {"source": "doc:gioi-thieu.md", "target": "doc:hoi-dap.md"},
  {"source": "doc:hoi-dap.md", "target": "record:facial-co-ban"},
  {"source": "doc:hoi-dap.md", "target": "record:tri-nam"},
  {"source": "doc:hoi-dap.md", "target": "record:combo-tri-nam-3-buoi"},
  {"source": "doc:hoi-dap.md", "target": "doc:dat-lich.md"},
  {"source": "doc:uu-dai.md", "target": "record:combo-facial-goi-dau"},
  {"source": "doc:uu-dai.md", "target": "record:combo-massage-goi-dau"},
  {"source": "doc:uu-dai.md", "target": "record:combo-tri-nam-3-buoi"},
  {"source": "doc:uu-dai.md", "target": "record:lieu-trinh-da-mun-5-buoi"}
];

export const SAMPLE_BOUNDS: GraphViewBounds = {"left": -63.9, "top": 0, "width": 894, "height": 379.7};
