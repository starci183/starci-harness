import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';
import { HeroBars3, HeroLink } from '../core/leaf/Icon/heroicons.js';
import { HeroHashtag } from './heroicons.js';
import { glyph } from './vaultFixtures.js';

/**
 * SidePanel: tabbed vault inspector panel (backlinks, outline, tags) with count badges
 * and inert region loading (`withRegionInert`).
 */
const meta: Meta = {
  title: 'Vault/SidePanel',
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj;

const PANEL_TABS: ReadonlyArray<G.SidePanelTab> = [
  {
    id: 'backlinks',
    icon: glyph(HeroLink),
    label: 'Liên kết đến',
    count: 3,
    content: <G.Text>Chính sách khách hàng thân thiết, Bắt đầu từ đây, Quy trình chăm sóc da mặt.</G.Text>,
  },
  {
    id: 'outline',
    icon: glyph(HeroBars3),
    label: 'Mục lục',
    count: 4,
    content: <G.Text>Bảng giá dịch vụ, Chăm sóc da, Liệu trình định kỳ, Ghi chú vận hành.</G.Text>,
  },
  {
    id: 'tags',
    icon: glyph(HeroHashtag),
    label: 'Thẻ',
    content: <G.Text>#gia #dich-vu/combo #cham-soc-da</G.Text>,
  },
];

export const Interactive: Story = {
  render: () => {
    const [active, setActive] = useState('backlinks');
    return (
      <div style={{ height: '22rem', width: '18rem', border: '1px solid var(--separator)', borderRadius: 'var(--grammar-radius-surface)', overflow: 'auto' }}>
        <G.SidePanel
          label="Bảng bên"
          activeId={active}
          onSelect={setActive}
          tabs={PANEL_TABS}
        />
      </div>
    );
  },
};

export const Loading: Story = {
  render: () => (
    <div style={{ width: '18rem' }}>
      <G.Section title="Bảng bên đang tải" isLoading>
        <div style={{ height: '18rem', border: '1px solid var(--separator)', borderRadius: 'var(--grammar-radius-surface)', overflow: 'auto' }}>
          <G.SidePanel
            label="Bảng bên"
            activeId="backlinks"
            onSelect={() => undefined}
            tabs={PANEL_TABS}
          />
        </div>
      </G.Section>
    </div>
  ),
};
