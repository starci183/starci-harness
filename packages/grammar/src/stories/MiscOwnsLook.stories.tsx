import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { BookGlyph } from './fixtures.js';

/**
 * Final 3 `component-owns-look` overrides eliminated (A11-06-FINAL3):
 * 1. `Text tone="info"` + `tone="danger"` replaces `FileDropzone -> Text` CSS colour override.
 * 2. `SidePanelContext` lets `ListRow` self-stamp `data-grammar-in-side-panel="true"` and own its item radius.
 * 3. `PrimaryRailLayout` draws its divider on its own `[data-grammar-rail-region="true"]` child without targeting `Rail`.
 */
const meta: Meta = {
  title: 'Foundations/Final owns-look convergence',
  parameters: { layout: 'padded', grammar: { catalog: true } },
};
export default meta;
type Story = StoryObj;

export const FinalThreeVerified: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.Cluster gap="inline">
        <G.Text role="label.item" tone="info">Drop files to upload</G.Text>
        <G.Text role="label.item" tone="danger">File exceeds 10 MB limit</G.Text>
      </G.Cluster>

      <G.SidePanel
        label="Inspector"
        activeId="links"
        onSelect={() => undefined}
        tabs={[
          {
            id: 'links',
            icon: <G.Icon source={BookGlyph} usage="control" />,
            label: 'Backlinks',
            content: (
              <G.Section
                kind="list"
                title="Linked notes"
                empty={<G.EmptyNotice message="No linked notes" />}
                items={[
                  { id: 'note-1', title: 'Q4 Launch Plan', description: 'Updated 2 hours ago' },
                ]}
              />
            ),
          },
        ]}
      />

      <G.PrimaryRailLayout
        isDivided
        primary={
          <G.SurfaceCard label="Primary column">
            <G.Text>Main document content.</G.Text>
          </G.SurfaceCard>
        }
        rail={
          <G.SurfaceCard label="Rail column">
            <G.Text>Summary sidebar.</G.Text>
          </G.SurfaceCard>
        }
      />
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    const infoText = canvasElement.querySelector('[data-component="Text"][data-tone="info"]');
    expect(infoText).not.toBeNull();

    const panelRow = canvasElement.querySelector('li[data-component="ListRow"][data-grammar-in-side-panel="true"]');
    expect(panelRow).not.toBeNull();

    const dividedRail = canvasElement.querySelector('.starci-core-primary-rail-layout[data-grammar-layout-divided="true"] > [data-grammar-rail-region="true"]');
    expect(dividedRail).not.toBeNull();
  },
};
