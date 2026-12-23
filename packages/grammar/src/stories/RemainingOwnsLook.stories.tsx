import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { BookGlyph } from './fixtures.js';

/**
 * Remaining `component-owns-look` convergence (A11-06):
 * 1. `Section` filter row provides `SectionFilterContext`; `Select` self-stamps `data-grammar-in-section-filter="true"` and owns `white-space: nowrap`.
 * 2. `ListRow` loading skeletons use `Skeleton shape="box" radius="full"` so `Skeleton` owns its own corner radius.
 * 3. `ListRow` and `FileTree` stamp `data-grammar-row-more-host="true"` so `RowMore` reveals without a `Sidebar -> ListRow` cross-component selector.
 */
const meta: Meta = {
  title: 'Foundations/Remaining owns-look convergence',
  parameters: { layout: 'padded', grammar: { catalog: true } },
};
export default meta;
type Story = StoryObj;

const noop = (): void => undefined;

export const FilterSelectAndRowParts: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.Section
        kind="list"
        title="Invoices"
        empty={<G.EmptyNotice message="No invoices" />}
        filter={
          <G.Select
            name="status"
            label="Status"
            appearance="compact"
            value="all"
            onValueChange={noop}
            options={[
              { id: 'all', label: 'All statuses' },
              { id: 'paid', label: 'Paid' },
            ]}
          />
        }
        items={[
          {
            id: 'inv-1',
            title: 'Invoice #2041',
            description: 'Minh Coffee Roasters',
            leading: { icon: BookGlyph },
            badges: [{ label: 'Paid', tone: 'success' }],
            menu: {
              label: 'Invoice actions',
              entries: [{ id: 'open', label: 'Open invoice', onAction: noop }],
            },
          },
        ]}
      />

      <G.Section
        kind="list"
        title="Loading invoices"
        empty={<G.EmptyNotice message="No invoices" />}
        isLoading
        items={[
          {
            id: 'inv-load',
            title: 'Invoice #2042',
            description: 'Loading row',
            leading: { icon: BookGlyph },
            badges: [{ label: 'Paid', tone: 'success' }],
          },
        ]}
      />
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    const filterSelect = canvasElement.querySelector('[data-component="Select"][data-grammar-in-section-filter="true"]');
    expect(filterSelect).not.toBeNull();
    const trigger = filterSelect?.querySelector('.starci-core-select-trigger');
    expect(trigger).not.toBeNull();
    if (trigger !== null && trigger !== undefined) {
      expect(getComputedStyle(trigger).whiteSpace).toBe('nowrap');
    }

    const rowHost = canvasElement.querySelector('li[data-component="ListRow"][data-grammar-row-more-host="true"]');
    expect(rowHost).not.toBeNull();

    const skeletonFull = canvasElement.querySelectorAll('.starci-core-list-row[data-grammar-skeleton="true"] .starci-core-skeleton[data-radius="full"]');
    expect(skeletonFull.length).toBe(1);
    // A badge whose words are known loads as its own ready box; only a wordless one is a bone.
    expect(canvasElement.querySelectorAll('.starci-core-list-row[data-grammar-skeleton="true"] .starci-core-list-row-badges .starci-core-skeleton-placeholder').length).toBe(1);
  },
};
