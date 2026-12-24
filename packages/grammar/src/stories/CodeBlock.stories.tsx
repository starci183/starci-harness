import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix } from './fixtures.js';
import { State } from './fixtures.js';

const meta: Meta = { title: 'Catalog/CodeBlock', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const SAMPLE_CODE = [
  'export const totalOf = (prices: readonly number[]): number =>',
  '  prices.reduce((sum, item) => sum + item, 0)',
].join('\n');

const Scene = () => (
  <G.Stack gap="section">
    <G.CodeBlock
      language="ts"
      path="src/rules/pricing.ts"
      code={SAMPLE_CODE}
      highlightLines={[2]}
      note="Tổng tiền luôn được tính từ danh sách giá đã xác nhận."
    />
    <G.CodeBlock
      language="ts"
      path="src/rules/pricing.ts"
      diff={[
        { kind: 'same', text: 'export const totalOf = (prices: readonly number[]): number =>' },
        { kind: 'del', text: '  prices.reduce((sum, item) => sum + item)' },
        { kind: 'add', text: '  prices.reduce((sum, item) => sum + item, 0)' },
      ]}
    />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };

/** A narrow diff: the file name stays whole and the change count goes under it; the words are the app's. */
export const NarrowDiff: Story = {
  render: () => (
    <div style={{ maxWidth: '20rem' }}>
      <G.CodeBlock
        language="typescript"
        path="src/rules/pricing.ts"
        labels={{ copy: 'Sao chép', copied: 'Đã sao chép', copyError: 'Không sao chép được', lines: (first, last) => `dòng ${String(first)}–${String(last)}`, marked: (count) => `${String(count)} dòng được đánh dấu`, changes: (added, removed) => `thêm ${String(added)} · bỏ ${String(removed)}`, added: 'Thêm', removed: 'Bỏ' }}
        diff={[{ kind: 'add', text: SAMPLE_CODE }]}
      />
    </div>
  ),
};

const sampleCode = `export const verifyWebhook = (payload: string, signature: string): boolean => {\n  return timingSafeEqual(sign(payload), signature)\n}`;

export const CodeBlockLoading: Story = {
  render: () => (
    <Matrix maxWidth={720}>
      <State label="CodeBlock — ready vs loading" direction="column">
        <G.Stack gap="row">
          <G.CodeBlock code={sampleCode} language="ts" path="src/webhook/verify.ts" />
          <G.CodeBlock code={sampleCode} language="ts" path="src/webhook/verify.ts" isLoading />
        </G.Stack>
      </State>
    </Matrix>
  ),
};

CodeBlockLoading.parameters = { ...{ layout: 'padded' }, ...CodeBlockLoading.parameters };
