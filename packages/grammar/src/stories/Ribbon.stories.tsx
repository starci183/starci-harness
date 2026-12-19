import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';
import { RIBBON, RIBBON_BOTTOM } from './vaultFixtures.js';

/**
 * Ribbon: vertical vault action rail with top and bottom glyph groups, active state,
 * end-placed tooltips, and inert region loading (`withRegionInert`).
 */
const meta: Meta = {
  title: 'Vault/Ribbon',
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj;

export const Interactive: Story = {
  render: () => {
    const [active, setActive] = useState('files');
    return (
      <div style={{ height: '24rem', width: '3.5rem', border: '1px solid var(--separator)', borderRadius: 'var(--grammar-radius-surface)', overflow: 'hidden' }}>
        <G.Ribbon
          label="Thanh công cụ"
          items={RIBBON}
          bottomItems={RIBBON_BOTTOM}
          activeId={active}
          onSelect={setActive}
        />
      </div>
    );
  },
};

export const Loading: Story = {
  render: () => (
    <G.Section title="Thanh công cụ đang tải" isLoading>
      <div style={{ height: '20rem', width: '3.5rem', border: '1px solid var(--separator)', borderRadius: 'var(--grammar-radius-surface)', overflow: 'hidden' }}>
        <G.Ribbon
          label="Thanh công cụ"
          items={RIBBON}
          bottomItems={RIBBON_BOTTOM}
          activeId="files"
          onSelect={() => undefined}
        />
      </div>
    </G.Section>
  ),
};
