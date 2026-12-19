import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { noop } from './fixtures.js';

/**
 * StatusBar: compact vault footer bar with leading and trailing status items, semantic tones
 * (`neutral`, `success`, `warning`, `danger`), interactive action items, and inert region loading.
 */
const meta: Meta = {
  title: 'Vault/StatusBar',
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj;

export const TonesAndActions: Story = {
  render: () => (
    <div style={{ maxInlineSize: '42rem', border: '1px solid var(--separator)', borderRadius: 'var(--grammar-radius-surface)', overflow: 'hidden' }}>
      <G.StatusBar
        label="Thanh trạng thái"
        start={[
          { id: 'links', content: '3 liên kết đến' },
          { id: 'branch', content: 'Chi nhánh Quận 1' },
        ]}
        end={[
          { id: 'words', content: '214 từ', tone: 'neutral' },
          { id: 'saved', content: 'Đã lưu', tone: 'success' },
          { id: 'sync', content: 'Đồng bộ lỗi, thử lại', tone: 'danger', onPress: noop },
        ]}
      />
    </div>
  ),
};

export const Loading: Story = {
  render: () => (
    <div style={{ maxInlineSize: '42rem' }}>
      <G.Section title="Trạng thái đang tải" isLoading>
        <G.StatusBar
          label="Thanh trạng thái"
          start={[{ id: 'links', content: '3 liên kết đến' }]}
          end={[
            { id: 'words', content: '214 từ' },
            { id: 'saved', content: 'Đã lưu', tone: 'success' },
          ]}
        />
      </G.Section>
    </div>
  ),
};
