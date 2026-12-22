import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

/**
 * 0.37.21: three narrow-width fixes. A card or section label that carries a count chip or fact keeps its text at 390 (the row stays a row, the label
 * truncates); a Progress used as a list row's control has an intrinsic width; stacked panes sit one after another with no blank band under the aside.
 */
const meta: Meta = { title: 'Narrow fixes (0.37.21)', parameters: { grammar: { bleed: false } } };
export default meta;
type Story = StoryObj;

const ROWS = Array.from({ length: 3 }, (_, i) => ({ id: `r${i}`, title: `Platform ${i + 1}`, description: '0/3 items proven', href: `#r${i}` }));

export const LabelWithCountAt390: Story = {
  name: 'Label with count or fact at 390',
  render: () => (
    <div data-host style={{ inlineSize: 390, display: 'flex', flexDirection: 'column', gap: 24 }}>
      <G.Section kind="list" title="Milestone" count={11} items={ROWS} empty={<G.EmptyNotice message="Empty" />} />
      <G.Section kind="list" title="Your projects" fact="2 running" items={ROWS} empty={<G.EmptyNotice message="Empty" />} />
      <G.Section kind="list" title="A very long group name to test truncating text at a narrow width" count={3} items={ROWS} empty={<G.EmptyNotice message="Empty" />} />
    </div>
  ),
};

export const ProgressAsRowControl: Story = {
  name: 'Progress as a row control',
  render: () => (
    <div data-host style={{ inlineSize: 390 }}>
      <G.Section
        kind="list"
        title="Milestone"
        items={ROWS.map((row, i) => ({ ...row, control: <G.Progress label={`Progress ${row.title}`} value={(i + 1) * 30} /> }))}
        empty={<G.EmptyNotice message="Empty" />}
      />
    </div>
  ),
};

const NOTHING = () => undefined;
const MENU = { label: 'More', entries: [{ id: 'remove', label: 'Remove', onAction: NOTHING }] };
const TEXT = 'Chosen by the owner, used by two agents, checked thirty days ago';

/** One rule for the commands of a phone row: a short one on the title's line, a chip under the words, a long command or a wide control under everything. */
export const RowCommandsAt390: Story = {
  name: 'Row commands at 390 (0.64.118)',
  render: () => (
    <div data-host style={{ inlineSize: 390 }}>
      <G.Section
        kind="list"
        title="Accounts"
        items={[
          { id: 'switch', title: 'Remind guests of a visit', leading: { avatar: { name: 'Remind' } }, control: <G.Switch label="On" isLabelHidden defaultSelected />, menu: MENU },
          { id: 'short', title: 'Main account', description: TEXT, leading: { avatar: { name: 'Main' } }, badges: [{ label: 'Needs you', tone: 'warning' }], action: { label: 'Edit', press: NOTHING }, menu: MENU },
          { id: 'long', title: 'Source', description: TEXT, action: { label: 'Restore the first settings', press: NOTHING } },
          { id: 'wide', title: 'A basic facial is 450.000 ₫ for an hour', description: 'Rule', control: <G.Select label="Applies to" options={[{ id: 'one', label: 'This agent only' }]} defaultValue="one" />, menu: MENU },
        ]}
        empty={<G.EmptyNotice message="Empty" />}
      />
    </div>
  ),
};

const MANY = Array.from({ length: 11 }, (_, i) => ({ id: `m${i}`, title: `Milestone ${i + 1}`, description: '0/3 items proven', href: `#m${i}` }));
const ASIDE_ROWS = Array.from({ length: 4 }, (_, i) => ({ id: `a${i}`, title: `Item ${i + 1}`, description: 'The item description sits on the second line' }));
const StackedPage = () => (
  <G.Page chrome="panes" layout="workspace" header={{ title: 'Book shop' }}>
    <G.PaneGrid label="Details" areas={{ base: ['aside', 'main'], wide: ['main aside'] }} columns={{ base: ['fill'], wide: ['fill', 'standard'] }}>
      <G.Pane area="aside" content="full" label="Info">
        <G.PaneSection><G.Section kind="list" title="Codes" items={ASIDE_ROWS} empty={<G.EmptyNotice message="Empty" />} /></G.PaneSection>
      </G.Pane>
      <G.Pane area="main" scroll label="Content">
        <G.PaneSection gap="section"><G.Section kind="list" title="Milestone" count={11} items={MANY} empty={<G.EmptyNotice message="Empty" />} /></G.PaneSection>
      </G.Pane>
    </G.PaneGrid>
  </G.Page>
);

export const StackedPanesNoGap: Story = {
  name: 'Stacked panes, no blank band (390)',
  parameters: { layout: 'fullscreen' },
  render: () => <StackedPage />,
};

/** A list in an open fold: the accordion is the one surface, so its rows are flat on the body's words, never a card in the card. */
export const ListInOpenFold: Story = {
  render: () => (
    <G.Accordion
      label="Documents"
      defaultExpandedIds={['docs']}
      items={[{
        id: 'docs',
        title: 'Documents',
        summary: '2 documents',
        content: <G.Section kind="list" ariaLabel="Documents" items={[{ id: 'a', title: 'Price list 2026', description: 'Public, 14 passages', href: '#a' }, { id: 'b', title: 'Opening hours', description: 'Internal, 3 passages', href: '#b' }]} empty={null} />,
      }]}
    />
  ),
};
