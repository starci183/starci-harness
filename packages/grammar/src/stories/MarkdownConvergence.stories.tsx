import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { parse } from '../core/ext/markdown/parse.js';
import { Markdown as ExtMarkdown } from '../core/ext/markdown/react/index.js';
import '../core/ext/markdown/styles.css';
import { Matrix, State } from './fixtures.js';

/**
 * Markdown convergence: `@starci/grammar/core/ext/markdown/react` renders fenced code and diff blocks through
 * Grammar's core `CodeBlock` (zero duplicate `.starci-md-pre` / `.starci-md-line` DOM) and shares `safeUrls` with core `Markdown`.
 * Renders in both Core and Offset Pop families, light and dark via the Storybook toolbar.
 */
const meta: Meta = { title: 'Surfaces/Markdown Convergence', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const EXT_SAMPLE = `## Kiểm tra chữ ký webhook trước khi xử lý

Mọi yêu cầu từ đối tác phải xác thực chữ ký HMAC-SHA256 trước khi ghi vào hàng đợi xử lý.

\`\`\`ts file="src/modules/webhook/verify.ts" start=12 highlight=14-15
export const verifySignature = (payload: string, signature: string, secret: string): boolean => {
  const expected = computeHmacSha256(payload, secret)
  return timingSafeEqual(expected, signature)
}
\`\`\`

\`\`\`diff title="src/modules/webhook/verify.ts" lang="ts"
 export const verifySignature = (payload: string, signature: string, secret: string): boolean => {
-  return computeHmacSha256(payload, secret) === signature
+  return timingSafeEqual(computeHmacSha256(payload, secret), signature)
 }
\`\`\`

:::info
Dùng so sánh hằng thời gian để tránh rò rỉ thông tin theo thời gian phản hồi.
:::

Liên kết hợp lệ: [Tài liệu bảo mật](/docs/security). Liên kết không an toàn bị vô hiệu hoá: [thử nghiệm](javascript:alert(1)).
`;

const EXT_TREE = parse(EXT_SAMPLE);

const CORE_SAMPLE = `## Tóm tắt phiên bản phát hành

Đã hợp nhất bộ phân tích cú pháp \`parseMdast\` và kiểm tra liên kết an toàn giữa **Markdown** lõi và phần mở rộng.

- Khối mã và khối \`diff\` trong phần mở rộng dùng chung \`CodeBlock\`.
- Liên kết không an toàn như [mã độc](javascript:alert(1)) luôn hiển thị dưới dạng văn bản thuần.
`;

/** Extension Markdown rendering fenced code + diff via core CodeBlock, beside core Markdown sharing parseMdast & safeUrls. */
export const ExtUsesCoreCodeBlock: Story = {
  render: () => (
    <Matrix>
      <State label="ext/markdown (code & diff rendered via core CodeBlock)" direction="column">
        <div style={{ maxWidth: '42rem' }}>
          <ExtMarkdown
            profile="prose"
            tree={EXT_TREE}
            ariaLabel="Tài liệu kỹ thuật mẫu"
            highlights={[{ id: 'h1', start: 47, end: 118, tone: 'warning', note: 'Bước bắt buộc ở tầng cổng vào.' }]}
          />
        </div>
      </State>
      <State label="Core Markdown (shared parseMdast & safeUrls)" direction="column">
        <div style={{ maxWidth: '42rem' }}>
          <G.Markdown source={CORE_SAMPLE} ariaLabel="Ghi chú phát hành" />
        </div>
      </State>
    </Matrix>
  ),
};
