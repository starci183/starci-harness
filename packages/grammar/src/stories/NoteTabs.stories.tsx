import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';
import { HeroDocumentText, HeroLink } from '../core/leaf/Icon/heroicons.js';
import { glyph } from './vaultFixtures.js';

/**
 * NoteTabs: horizontal strip of open vault tabs with pinned tabs, unsaved dirty indicators,
 * close buttons, trailing action, and inert region loading (`withRegionInert`).
 */
const meta: Meta = {
  title: 'Vault/NoteTabs',
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj;

const INITIAL_TABS: readonly G.NoteTab[] = [
  { id: 'n-price', title: 'Bảng giá dịch vụ', icon: glyph(HeroDocumentText), isPinned: true },
  { id: 'n-facial', title: 'Quy trình chăm sóc da mặt cho khách lần đầu', icon: glyph(HeroDocumentText), isDirty: true },
  { id: 'n-vip', title: 'Chính sách khách hàng thân thiết', icon: glyph(HeroDocumentText) },
  { id: 'graph', title: 'Đồ thị kiến thức', icon: glyph(HeroLink) },
];

export const Interactive: Story = {
  render: () => {
    const [tabs, setTabs] = useState<readonly G.NoteTab[]>(INITIAL_TABS);
    const [active, setActive] = useState('n-facial');
    return (
      <div style={{ maxInlineSize: '42rem', border: '1px solid var(--separator)', borderRadius: 'var(--grammar-radius-surface)' }}>
        <G.NoteTabs
          label="Ghi chú đang mở"
          tabs={tabs}
          activeId={active}
          onSelect={setActive}
          onClose={(id) => setTabs((now) => now.filter((tab) => tab.id !== id))}
          closeLabel={(title) => `Đóng ${title}`}
          pinnedLabel="Đã ghim"
          trailing={<G.IconButton variant="link" glyph="pencil" label="Ghi chú mới" />}
        />
      </div>
    );
  },
};

export const Loading: Story = {
  render: () => (
    <div style={{ maxInlineSize: '42rem' }}>
      <G.Section title="Đang tải thẻ ghi chú" isLoading>
        <G.NoteTabs
          label="Ghi chú đang mở"
          tabs={INITIAL_TABS}
          activeId="n-price"
          onSelect={() => undefined}
          onClose={() => undefined}
        />
      </G.Section>
    </div>
  ),
};
