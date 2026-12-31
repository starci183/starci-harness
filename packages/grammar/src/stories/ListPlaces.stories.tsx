import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';
import * as G from '../common/index.js';

/** Where the parts of a list stand: its states in one place, its rows off their hairlines, steps that are only read on the ground. */
const meta: Meta = { title: 'Composites/List places' };
export default meta;
type Story = StoryObj;

const noop = () => undefined;

/** One list, one place for the state: a row with two commands sends its chip under its words, so its neighbour's chip stands there too. */
export const StatesInOnePlace: Story = {
  render: () => (
    <div style={{ maxInlineSize: 572 }}>
      <G.Section
        kind="list"
        title="Experience"
        empty={null}
        items={[
          { id: 'one', title: 'One charge for two presses', description: 'Signed on 12 December, public', badges: [{ label: 'Verified', tone: 'success' }], control: <G.Switch label="Public" isLabelHidden isSelected onSelectedChange={noop} />, action: { label: 'Copy the link', press: noop } },
          { id: 'two', title: 'Rate limit per customer', description: 'Sent on 18 December', badges: [{ label: 'Waiting', tone: 'warning' }] },
          { id: 'three', title: 'A queue that retries', description: 'Sent on 19 December', badges: [{ label: 'Returned', tone: 'danger' }], action: { label: 'Edit', press: noop } },
        ]}
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    for (const row of canvasElement.querySelectorAll('.starci-core-list-row')) {
      const [words, chip] = ['copy', 'trail'].map((part) => row.querySelector(`.starci-core-list-row-${part}`)?.getBoundingClientRect());
      if (words === undefined || chip === undefined) throw new Error('a row without words or a state');
      await expect(chip.top).toBeGreaterThanOrEqual(words.bottom - 1);
      await expect(Math.abs(chip.left - words.left)).toBeLessThanOrEqual(1);
    }
  },
};

/** A list in a drawer: Core gives its rows a card row's room, so no command touches a hairline; Offset Pop keeps its own row box. */
export const RowsInADrawer: Story = {
  render: () => (
    <G.Drawer isOpen title="Versions" onOpenChange={noop}>
      <G.Section
        kind="list"
        ariaLabel="Versions"
        empty={null}
        items={[
          { id: 'seven', title: 'Version 7', description: 'Running, released on 21 December' },
          { id: 'six', title: 'Version 6', description: 'Released on 20 December', action: { label: 'Go back to it', press: noop } },
        ]}
      />
    </G.Drawer>
  ),
  play: async () => {
    await waitFor(() => expect(document.querySelectorAll('.starci-core-drawer .starci-core-list-row').length).toBe(2));
    const room = document.querySelector('[data-grammar-family="core"]') === null ? 4 : 12;
    for (const row of document.querySelectorAll('.starci-core-drawer .starci-core-list-row')) {
      await expect(Number.parseFloat(getComputedStyle(row).paddingBlockStart)).toBeGreaterThanOrEqual(room);
      await expect(Number.parseFloat(getComputedStyle(row).paddingBlockEnd)).toBeGreaterThanOrEqual(room);
    }
  },
};

export const StepsOnlyRead: Story = {
  render: () => (
    <G.StepSequence
      label="From your repository to a line on your CV"
      orientation="vertical"
      steps={[
        { id: 'bring', title: 'Bring a repository', description: 'Any subject, any language. One command adds the folder.' },
        { id: 'prove', title: 'Prove each concept', description: 'A test, a probe or a reader of the code.' },
        { id: 'line', title: 'Take the line', description: 'Every finished milestone gives one.' },
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    const steps = [...canvasElement.querySelectorAll('.starci-core-step-sequence-item')];
    await expect(steps.length).toBe(3);
    for (const step of steps) {
      await expect(getComputedStyle(step).backgroundColor).toBe('rgba(0, 0, 0, 0)');
      await expect(getComputedStyle(step).borderInlineStartWidth).toBe('0px');
    }
  },
};

/** The number of a numbered row stands on its title's line, whatever stands under the title. */
export const NumberOnTheTitle: Story = {
  render: () => (
    <G.Section
      kind="list"
      title="From your repository to a line on your CV"
      empty={null}
      items={[
        { id: 'bring', leading: { step: 1 }, title: 'Bring a repository', description: 'Any subject, any language. One command adds the folder.' },
        { id: 'prove', leading: { step: 2 }, title: 'Prove each concept', description: 'A test, a probe or a reader of the code, whichever the concept asks for.' },
        { id: 'line', leading: { step: 3 }, title: 'Take the line' },
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    const middle = (element: Element | null): number => {
      const box = element?.getBoundingClientRect();
      if (box === undefined) throw new Error('a row without a number or a title');
      return box.top + box.height / 2;
    };
    for (const row of canvasElement.querySelectorAll('.starci-core-list-row')) {
      await expect(Math.abs(middle(row.querySelector('[data-grammar-step]')) - middle(row.querySelector('.starci-core-list-row-title')))).toBeLessThanOrEqual(2);
    }
  },
};

/** A pane raised beside another is a card with two like sides: a full-width thread stands as far from its end edge as from its start edge. Offset Pop raises no pane: there the end is the page's own edge. */
export const ThreadBesideAList: Story = {
  render: () => (
    <G.Page chrome="panes" header={{ breadcrumbs: { label: 'Breadcrumb', items: [{ id: 'home', label: 'Workspace', href: '#home' }, { id: 'mail', label: 'Mail' }] } }}>
      <G.PaneGrid label="Mail" areas={{ base: ['thread'], medium: ['list thread'] }} columns={{ base: ['fill'], medium: ['standard', 'fill'] }}>
        <G.Pane area="list" content="full" label="Letters"><G.PaneSection><G.Text>Letters</G.Text></G.PaneSection></G.Pane>
        <G.Pane area="thread" content="full" label="Letter" footer={<G.Button variant="border" onPress={noop}>Answer</G.Button>}>
          <G.PaneSection grow><G.Section title="A price for twenty orchids"><G.Text>Good morning</G.Text></G.Section></G.PaneSection>
        </G.Pane>
      </G.PaneGrid>
    </G.Page>
  ),
  play: async ({ canvasElement }) => {
    const pane = canvasElement.querySelector('[data-grammar-pane-area="thread"]')?.getBoundingClientRect();
    const words = canvasElement.querySelector('[data-grammar-pane-area="thread"] .starci-core-section')?.getBoundingClientRect();
    if (pane === undefined || words === undefined) throw new Error('no thread');
    if (canvasElement.closest('[data-grammar-family="core"]') === null && canvasElement.querySelector('[data-grammar-family="core"]') === null) return;
    await expect(Math.abs((words.left - pane.left) - (pane.right - words.right))).toBeLessThanOrEqual(1);
  },
};

/** Two lines in a pane: Core keeps 12 between the words (or the 40 mark) and the hairlines, as in a card; a row of one line stays the navigation row. */
export const TwoLinesInAPane: Story = {
  render: () => (
    <div style={{ maxInlineSize: 390 }}>
      <G.PaneGrid label="Connections" areas={['main']} columns={['fill']}>
        <G.Pane area="main" label="Connections">
          <G.PaneSection>
            <G.Section
              kind="list"
              title="In use"
              empty={null}
              items={[
                { id: 'one', title: 'Google Sheets', description: '3 accounts, 22 November', leading: { avatar: { name: 'Google Sheets' } }, action: { label: 'Open', press: noop } },
                { id: 'two', title: 'Payments', description: 'Flower Spa, 22 November', leading: { avatar: { name: 'Payments' } }, action: { label: 'Open', press: noop } },
                { id: 'three', title: 'One line only', action: { label: 'Open', press: noop } },
              ]}
            />
          </G.PaneSection>
        </G.Pane>
      </G.PaneGrid>
    </div>
  ),
};
