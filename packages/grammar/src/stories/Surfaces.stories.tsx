import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';
import { BookGlyph, Matrix, PlusGlyph, State, familyScope, noop, placeholderImage } from './fixtures.js';
import turtleUrl from './assets/turtle.png';

/**
 * Surfaces: cards, collections, reading frames and scroll regions — the containers every family
 * gives its material treatment (Offset Pop's ink outline and hard offset shadow, …).
 */
const meta: Meta = {
  title: 'Surfaces',
};
export default meta;

type Story = StoryObj;

/**
 * Where the name sits follows the card's kind: a card that heads a section carries its label
 * outside the material, in both families, flush with the card edge; a tile carries its name inside, beside its mark.
 */
export const SurfaceCardLabelByKind: Story = {
  name: 'SurfaceCard label by kind',
  render: () => (
    <div data-story-label-by-kind="true" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '1.5rem', maxWidth: 720 }}>
      <div data-story-kind="section">
        <G.SurfaceCard label="Group info">
          <G.Text>Keep the streak going with one short task a day.</G.Text>
        </G.SurfaceCard>
      </div>
      <div data-story-kind="tile">
        <G.SurfaceCard kind="tile" name="Google Drive" mark={{ icon: BookGlyph }} description="Reads the files you share." badge={{ label: 'Connected', tone: 'success', isDot: true }} action={{ label: 'Open', press: noop }} />
      </div>
    </div>
  ),
};

const dnaPlanOptions = [
  { id: 'starter', label: 'Starter' },
  { id: 'team', label: 'Team' },
];

/** A page with a floating card among other content, holding controls. */
const FloatingCardPage = () => (
  <div data-story-dna-page="true" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', minWidth: 0, maxWidth: 640 }}>
    <G.Section title="Weekly review" description="A floating card among other content.">
    <div data-story-dna="floating">
      <G.SurfaceCard label="This week" fact="3 items">
        <G.Text>Keep the streak going with one short task a day.</G.Text>
        <div data-story-dna="controls" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '0.75rem', alignItems: 'end' }}>
          <G.Input id="dna-input" name="name" label="Name" />
          <G.Select label="Plan" options={dnaPlanOptions} defaultValue="team" />
          <G.Button variant="primary" onPress={noop}>Save</G.Button>
        </div>
      </G.SurfaceCard>
    </div>
    </G.Section>
  </div>
);

/**
 * The family DNA on one page, light and dark: a floating card (label above the material, the page's commonest card)
 * and the 40px controls (Input, Select, Button) inside it.
 */
export const FloatingCard: Story = {
  parameters: { grammar: { bleed: false, catalog: true } },
  render: (_, { globals }) => (
    <Matrix>
      {(['light', 'dark'] as const).map((theme) => (
        <div key={theme} data-story-dna-theme={theme}>
        <G.GrammarRoot {...familyScope(globals)}>
          <div style={{ padding: '1.5rem', background: 'var(--background, Canvas)' }}>
            <FloatingCardPage />
          </div>
        </G.GrammarRoot>
        </div>
      ))}
    </Matrix>
  ),
};


export const SurfaceCard: Story = {
  render: () => (
    <Matrix maxWidth={640}>
      <State label="Labelled with a fact" direction="column">
        <G.SurfaceCard label="This week" fact="3 items">
          <G.Text>Keep the streak going with one short task a day.</G.Text>
        </G.SurfaceCard>
      </State>
      <State label="Whole-card action (link)" direction="column">
        <G.SurfaceCard ariaLabel="Grammar basics" wholeAction={{ kind: 'link', href: '#item', label: 'Open Grammar basics' }}>
          <G.Heading level={3}>Grammar basics</G.Heading>
          <G.Text tone="muted">12 items</G.Text>
        </G.SurfaceCard>
      </State>
      <State label="States" direction="column">
        <G.SurfaceCard label="Pending" state="pending"><G.Text>Syncing…</G.Text></G.SurfaceCard>
        <G.SurfaceCard label="Unavailable (disabled)" state="unavailable"><G.Text>Not included in your plan.</G.Text></G.SurfaceCard>
        <G.SurfaceCard label="Negative (invalid)" state="negative"><G.Text>The import failed.</G.Text></G.SurfaceCard>
      </State>
    </Matrix>
  ),
};

/**
 * The accent corner: one logical corner of a media viewport at the Common
 * accent radius `--grammar-accent-corner`, the others at the family's surface radius.
 */
export const AccentCorner: Story = {
  render: (_, { globals }) => (
    <Matrix maxWidth={720}>
      <div data-story-accent-corner="true">
      <G.GrammarRoot {...familyScope(globals)}>
        <div style={{ padding: '1.5rem' }}>
        <State label="surface card framing image" direction="column">
          <G.SurfaceCard>
            <G.Image assetSlot="story.accent-corner" ratio="1:1" alt="" src={turtleUrl} />
          </G.SurfaceCard>
        </State>
        </div>
      </G.GrammarRoot>
      </div>
    </Matrix>
  ),
};

const checkRows: readonly G.ListRowData[] = [
  { id: 'a', title: 'Email verified', state: 'affirmative' },
  { id: 'b', title: 'Payment method', description: 'Expires soon', state: 'cautionary' },
  { id: 'c', title: 'Two-factor', state: 'negative' },
  { id: 'd', title: 'Backup', state: 'pending' },
];

/** `Section kind="list"`: rows as data, drawn by one row, flat on the surface; the list answers for its empty and loading states. */
export const SectionList: Story = {
  name: 'Section kind list',
  render: () => (
    <Matrix maxWidth={640}>
      <State label="Rows with states, a fact and a caption" direction="column">
        <G.Section kind="list" title="Checks" fact="4 items" caption="Updated just now." items={checkRows} empty={<G.EmptyNotice message="Nothing to check." />} />
      </State>
      <State label="Verdict collection (a row reports a direction)" direction="column">
        <G.Section
          kind="list"
          title="Movement"
          items={[{ id: 'up', title: 'Ada', verdict: 'success' }, { id: 'down', title: 'Grace', verdict: 'danger' }]}
          empty={<G.EmptyNotice message="No movement." />}
        />
      </State>
      <State label="Loading (3 skeleton rows by default)" direction="column">
        <G.Section kind="list" title="Saved items" isLoading items={[]} empty={<G.EmptyNotice message="Nothing saved yet." />} />
      </State>
      <State label="Loading (the rows it was given, as geometry)" direction="column">
        <G.Section kind="list" title="Saved items" isLoading items={checkRows} empty={<G.EmptyNotice message="Nothing saved yet." />} />
      </State>
      <State label="Empty (a notice, not a list)" direction="column">
        <G.Section kind="list" title="Saved" items={[]} empty={<G.EmptyNotice message="Nothing saved yet." description="Saved items appear here." />} />
      </State>
    </Matrix>
  ),
};

/** A pressable row (`onPress` or `href`) ends in a muted chevron; a row with its own command, menu or control, or a plain row, draws none. */
export const PressableRowChevron: Story = {
  render: () => (
    <Matrix maxWidth={640}>
      <State label="onPress, href, with a fact, with a command (no chevron), plain (no chevron); loading keeps the space" direction="column">
        <G.Section kind="list" title="Items" empty={<G.EmptyNotice message="Nothing here." />} items={[
          { id: 'press', title: 'Open the item', description: 'Pressing the row opens it', onPress: noop },
          { id: 'fact', title: 'With a fact', meta: { text: '8 min ago' }, badges: [{ label: 'New' }], onPress: noop },
          { id: 'href', title: 'A link row', href: '#item' },
          { id: 'action', title: 'Has its own command', onPress: noop, action: { label: 'Resume', press: noop } },
          { id: 'plain', title: 'Not pressable' },
        ]} />
        <G.Section kind="list" title="Loading" isLoading empty={<G.EmptyNotice message="Nothing here." />} items={[{ id: 'a', title: 'Open the item', description: 'Pressing the row opens it', onPress: noop }]} />
      </State>
    </Matrix>
  ),
};

/** The row anatomy: leading mark, title with badges, one line, one visible command, a menu, a detail region. */
export const SurfaceCardListRow: Story = {
  name: 'SurfaceCard list row',
  render: () => (
    <Matrix maxWidth={720}>
      <State label="Several accounts of one provider" direction="column">
        <G.Section
          kind="list"
          title="Bank feed"
          fact="3 accounts"
          action={<G.Button variant="border" onPress={noop}>Add</G.Button>}
          empty={<G.EmptyNotice message="No accounts." />}
          items={[
            {
              id: 'main',
              leading: { icon: BookGlyph },
              title: 'Main account',
              badges: [{ label: 'Connected', tone: 'success', isDot: true }, { label: 'Test' }],
              description: 'Bank A · •••• 4321 · Holder name · Used by: Billing',
              menu: { label: 'Options for Main account', entries: [{ id: 'rename', label: 'Rename' }] },
            },
            {
              id: 'second',
              leading: { icon: BookGlyph },
              title: 'Second account',
              badges: [{ label: 'Unfinished', tone: 'warning', isDot: true }],
              description: 'Bank A · •••• 1234 · Holder name',
              action: { label: 'Continue', variant: 'border', press: noop },
              menu: { label: 'Options for Second account', entries: [{ id: 'rename', label: 'Rename' }] },
              state: 'cautionary',
            },
            {
              id: 'old',
              leading: { icon: BookGlyph },
              title: 'Old account',
              badges: [{ label: 'Needs attention', tone: 'danger', isDot: true }],
              description: 'Bank B · •••• 9876',
              menu: { label: 'Options for Old account', entries: [{ id: 'rename', label: 'Rename' }] },
              state: 'negative',
              detail: <G.Alert tone="negative" title="The provider rejected the last delivery" description="Check the key on the provider, then send a test." />,
            },
          ]}
        />
      </State>
      <State label="Avatars, positions and a destination" direction="column">
        <G.Section
          kind="list"
          title="Seats"
          empty={<G.EmptyNotice message="No seats." />}
          items={[
            { id: 'a', leading: { avatar: { name: 'Alex Morgan', kind: 'person' } }, title: 'Alex Morgan', description: 'Owner', action: { label: 'Open', href: '#alex' } },
            { id: 'b', leading: { position: 2 }, title: 'Second step', description: 'Runs after the first' },
          ]}
        />
      </State>
    </Matrix>
  ),
};

const ListTitleDestinationDemo = () => {
  const [followed, setFollowed] = useState(0);
  const rows: readonly G.ListRowData[] = [{
    id: 'review', title: 'Review the delivery request', description: 'A pending request with a native title destination.',
    href: '#delivery-request', onFollow: () => setFollowed((count) => count + 1),
    action: { label: 'Dismiss', press: noop },
  }];
  return (
    <Matrix maxWidth={640}>
      <State label="Title navigation and a separate command" direction="column">
        <G.Section kind="list" title="Pending requests" items={rows} empty={<G.EmptyNotice message="Nothing waiting" />} />
        <G.Text>{`Follow callbacks: ${followed}`}</G.Text>
      </State>
      <State label="Loading removes the title destination" direction="column">
        <G.Section kind="list" title="Pending requests" isLoading items={rows} empty={<G.EmptyNotice message="Nothing waiting" />} />
      </State>
    </Matrix>
  );
};

/** A row links its text title; following it reports navigation without enclosing sibling commands. */
export const ListTitleDestination: Story = {
  render: () => <ListTitleDestinationDemo />,
  play: async ({ canvasElement }) => {
    const scope = canvasElement;
    const link = scope.querySelector<HTMLAnchorElement>('a[href="#delivery-request"]');
    if (link === null) throw new Error('The row title is not a native destination');
    link.focus();
    link.click();
  },
};

const BusyItemActionDemo = () => {
  const [activations, setActivations] = useState(0);
  const activate = () => setActivations((count) => count + 1);
  return (
    <Matrix maxWidth={640}>
      <State label="Busy row commands and destinations keep their labels" direction="column">
        <G.Section kind="list" title="Providers" empty={<G.EmptyNotice message="No providers" />}
          items={[
            { id: 'install', title: 'Storage provider', action: { label: 'Installing', press: activate, isPending: true } },
            { id: 'open', title: 'Messaging provider', action: { label: 'Opening', href: '#provider', isPending: true } },
          ]} />
      </State>
      <State label="Busy tile action is pending rather than a skeleton" direction="column">
        <G.SurfaceCard kind="tile" name="Calendar provider" mark={{ icon: PlusGlyph }}
          description="Keep events in sync" action={{ label: 'Installing', press: activate, isPending: true }} />
      </State>
      <G.Text>{`Action activations: ${activations}`}</G.Text>
    </Matrix>
  );
};

/** ItemAction forwards the Button's action-owned pending state in both row and tile renderers. */
export const BusyItemAction: Story = {
  render: () => <BusyItemActionDemo />,
  play: ({ canvasElement }) => {
    const scope = canvasElement;
    const pending = scope.querySelectorAll<HTMLElement>('[data-action-pending="true"]');
    for (const action of pending) {
      action.click();
    }
  },
};

const FigureDestinationsDemo = () => {
  const [followed, setFollowed] = useState(0);
  const figures: readonly G.Figure[] = [
    { id: 'pending', term: 'Pending approvals', value: 3, meta: 'Needs attention', href: '#approvals', onFollow: () => setFollowed((count) => count + 1) },
    { id: 'completed', term: 'Completed', value: 8 },
    { id: 'unavailable', term: 'Archived requests', value: 2, href: '#archive', isDisabled: true },
    { id: 'coverage', term: 'Coverage', value: 97, unit: '%', href: '#coverage' },
  ];
  return (
    <Matrix maxWidth={960}>
      <State label="Whole figure cells navigate; their values stay neutral" direction="column">
        <G.Section kind="figures" title="Operations" items={figures} />
        <G.Text>{`Figure follow callbacks: ${followed}`}</G.Text>
      </State>
      <State label="Loading figures open nothing" direction="column">
        <G.Section kind="figures" title="Loading operations" items={figures} isLoading />
      </State>
    </Matrix>
  );
};

/** Native cell destinations share the root router without changing the metric's text treatment. */
export const FigureDestinations: Story = {
  render: () => <FigureDestinationsDemo />,
  play: async ({ canvasElement }) => {
    const scope = canvasElement;
    const link = scope.querySelector<HTMLAnchorElement>('a[href="#approvals"]');
    if (link === null) throw new Error('The whole figure cell has no destination');
    link.focus();
    link.click();
  },
};

const DisclosureDemo = () => {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set(['week-1']));
  const weeks = [
    { id: 'week-1', title: 'Week 1', summary: '3 items', body: 'Articles, plurals and pronouns.' },
    { id: 'week-2', title: 'Week 2', summary: '4 items', body: 'Present tenses.' },
    { id: 'week-3', title: 'Week 3', summary: 'Locked', body: 'Past tenses.', isDisabled: true },
  ];
  return (
    <G.Section title="Outline">
      <G.Accordion
        label="Outline"
        allowsMultipleExpanded
        expandedIds={[...open]}
        onExpandedChange={(ids) => setOpen(new Set(ids))}
        items={weeks.map((week) => ({
          id: week.id,
          title: week.title,
          summary: week.summary,
          content: <G.Text>{week.body}</G.Text>,
          isDisabled: week.isDisabled === true,
        }))}
      />
    </G.Section>
  );
};

const SingleDisclosureDemo = () => {
  const [expandedIds, setExpandedIds] = useState<readonly string[]>([]);
  return (
    <G.Section ariaLabel="Refund policy">
      <G.Accordion
        label="Refund policy"
        allowsMultipleExpanded
        expandedIds={expandedIds}
        onExpandedChange={setExpandedIds}
        items={[{ id: 'refund', title: 'Refund policy', content: <G.Text>Refunds are available within 14 days.</G.Text> }]}
      />
    </G.Section>
  );
};

export const SectionAccordion: Story = {
  name: 'Section with an Accordion',
  render: () => (
    <Matrix maxWidth={640}>
      <State label="Rows: one open, one disabled" direction="column"><DisclosureDemo /></State>
      <State label="Single item, collapsed" direction="column"><SingleDisclosureDemo /></State>
      <State label="Loading" direction="column">
        <G.Section title="Outline" isLoading>
          <G.Accordion label="Outline" allowsMultipleExpanded items={[{ id: 'w1', title: 'Week 1', summary: '3 items', content: 'x' }, { id: 'w2', title: 'Week 2', summary: '4 items', content: 'x' }]} />
        </G.Section>
      </State>
    </Matrix>
  ),
};

const stripFigures: readonly G.Figure[] = [
  { id: 'runtime', icon: BookGlyph, term: 'Runtime', value: 'Provisioned', meta: 'Verified 10:00' },
  { id: 'installs', icon: BookGlyph, term: 'Installations', value: 2, unit: 'modules', meta: 'Inventoried 10:00' },
  { id: 'capabilities', icon: BookGlyph, term: 'Capabilities on', value: '5/6', meta: '1 capability off' },
  { id: 'conversations', icon: BookGlyph, term: 'Conversations · 7 days', value: '1,596', unit: 'conversations', meta: 'Across 2 modules' },
];

/** `Section kind="figures"`: two to four key figures, flat: no tile, no ground, no border and no line, parted by whitespace; the section holds nothing else. */
export const SectionFiguresRibbon: Story = {
  name: 'Section kind figures',
  render: () => (
    <Matrix maxWidth={960}>
      <State label="Four figures with a title" direction="column">
        <G.Section kind="figures" title="Usage" items={stripFigures} />
      </State>
      <State label="Three figures, headless (an odd last figure keeps its column when narrow)" direction="column">
        <G.Section kind="figures" ariaLabel="Usage" items={stripFigures.slice(0, 3)} />
      </State>
      {([
        ['Narrow: 2 x 2 from 18rem of its own width', 400, stripFigures],
        ['Narrow: one column', 240, stripFigures],
        ['Narrow, odd last cell: 2 + 1', 400, stripFigures.slice(0, 3)],
      ] as const).map(([label, width, items]) => (
        <State key={label} label={label} direction="column">
          <div style={{ width, maxWidth: '100%' }}>
            <G.Section kind="figures" ariaLabel={label} items={items} />
          </div>
        </State>
      ))}
      <State label="Loading" direction="column">
        <G.Section kind="figures" title="Usage, loading" isLoading items={stripFigures} />
      </State>
    </Matrix>
  ),
};

/** `kind="tile"`: a peer you recognise and open. The name sits inside, beside its mark; status and action are at the bottom. */
export const SurfaceCardTile: Story = {
  name: 'SurfaceCard kind tile',
  render: () => (
    <Matrix maxWidth={960}>
      <State label="A grid of tiles: icon, logo and avatar marks; a status; an action or a whole-card link" direction="column">
        <G.Grid kind="cards">
          <G.SurfaceCard kind="tile" name="Google Drive" mark={{ icon: BookGlyph }} description="Reads the files you share with the agent." badge={{ label: 'Connected', tone: 'success', isDot: true }} action={{ label: 'Open', press: noop }} />
          <G.SurfaceCard kind="tile" name="Payments" mark={{ logo: { src: placeholderImage('Pay', 40), alt: '' } }} description="Matches incoming payments." badge={{ label: 'Not set up', tone: 'muted', isDot: true }} action={{ label: 'Set up', press: noop }} />
          <G.SurfaceCard kind="tile" name="Chat channel" mark={{ avatar: { name: 'Chat channel', kind: 'agent' } }} description="Answers customers in chat." wholeAction={{ kind: 'link', href: '#chat', label: 'Open Chat channel' }} />
        </G.Grid>
      </State>
      <State label="Loading" direction="column">
        <G.Grid kind="cards">
          <G.SurfaceCard kind="tile" isLoading name="Google Drive" mark={{ icon: BookGlyph }} description="Reads the files you share with the agent." badge={{ label: 'Connected', tone: 'success' }} action={{ label: 'Open', press: noop }} />
        </G.Grid>
      </State>
    </Matrix>
  ),
};


export const EmptyNotice: Story = {
  render: () => (
    <Matrix maxWidth={560}>
      <State label="Message only" direction="column">
        <G.EmptyNotice message="No items yet." />
      </State>
      <State label="With icon and action" direction="column">
        <G.EmptyNotice message="No saved items." description="Save an item to find it here." media={{ icon: BookGlyph }} actionLabel="Browse items" actionStartContent={<G.Icon source={PlusGlyph} usage="control" />} onAction={noop} />
      </State>
      <State label="Action pending" direction="column">
        <G.EmptyNotice message="Nothing to import." actionLabel="Refresh" isActionPending onAction={noop} />
      </State>
      <State label="Page state (scope page: an illustration at the state step, tied to its asset slot)" direction="column">
        <div data-story-empty="first-run">
          <G.EmptyNotice
            scope="page"
            message="This page does not exist."
            description="The address may be old."
            media={{ systemPage: 'not-found', illustration: { src: turtleUrl, loading: 'eager', assetSlot: 'story.first-run-art' } }}
            actionLabel="Back to the home page"
            onAction={noop}
          />
        </div>
      </State>
    </Matrix>
  ),
};

export const Section: Story = {
  render: () => (
    <Matrix maxWidth={720}>
      <State label="Region with count, trailing source meta and one page command" direction="column">
        <G.Section title="Installations" count={2} meta="Inventoried at 10:00, 26 Sep 2026 (GMT)" description="Twelve short notes." action={<G.Link variant="head" href="#">Share</G.Link>}>
          <G.SurfaceCard label="Grammar basics" headingLevel={3}><G.Text>Everything the guide covers.</G.Text></G.SurfaceCard>
        </G.Section>
      </State>
      <State label="Long list with a filter row: Section of rows, section spacing" direction="column">
        <G.Section
          kind="list"
          title="Customers"
          count={4}
          filter={<G.Tabs kind="filter" label="Plan" selectedKey="all" onSelect={noop} items={[{ id: "all", label: "All", count: 4 }, { id: "team", label: "Team", count: 2 }, { id: "solo", label: "Solo", count: 2 }]} />}
          items={[
            { id: "ada", title: "Ada Lovelace", description: "Team plan", badges: [{ label: "Active", tone: "success" }], action: { label: "Open", press: noop } },
            { id: "grace", title: "Grace Hopper", description: "Solo plan" },
            { id: "alan", title: "Alan Turing", description: "Team plan", badges: [{ label: "Overdue", tone: "warning" }] },
            { id: "edsger", title: "Edsger Dijkstra", description: "Solo plan", detail: <G.Alert tone="negative" title="Card expired" description="Ask for a new one." /> },
          ]}
          empty={<G.EmptyNotice message="No customers match." />}
        />
      </State>
      <State label="Ordered list" direction="column">
        <G.Section
          kind="list"
          title="Setup"
          headingLevel={3}
          items={[
            { id: "one", leading: { position: 1 }, title: "Connect a provider" },
            { id: "two", leading: { position: 2 }, title: "Invite the team", description: "They get an email." },
          ]}
          empty={<G.EmptyNotice message="Nothing to do." />}
        />
      </State>
      <State label="Empty list" direction="column">
        <G.Section kind="list" title="Customers" items={[]} empty={<G.EmptyNotice message="No customers yet." />} />
      </State>
      <State label="Loading (isLoading)" direction="column">
        <G.Section kind="list" title="Customers" description="Everyone on a plan." meta="Updated now" action={<G.Link variant="head" href="#">Share</G.Link>} items={[]} empty={null} isLoading />
      </State>
    </Matrix>
  ),
};

export const ImageFramed: Story = {
  render: () => (
    <Matrix maxWidth={640}>
      <State label="Framed with caption">
        <div style={{ width: 320 }}>
          <G.Image caption="Figure 1. Placeholder artwork." src={placeholderImage('Framed')} alt="Placeholder artwork" />
        </div>
      </State>
      <State label="Plain, square, contain">
        <div style={{ width: 200 }}>
          <G.Image plate="none" ratio="1:1" fit="contain" src={placeholderImage('Plain', 160)} alt="Plain placeholder artwork" />
        </div>
      </State>
      <State label="Asset slot (data-asset-slot / -sha256 / -prompt)">
        <div style={{ width: 200 }}>
          <G.Image plate="none" assetSlot="story.hero" assetSha256="0000" assetPrompt="Placeholder until interface.asset delivers the art" src={placeholderImage('Slot', 200)} alt="" />
        </div>
      </State>
    </Matrix>
  ),
};

export const MarkdownArticle: Story = {
  render: () => (
    <G.Markdown
      ariaLabel="Guide article"
      source={`# Articles in English\n\nUse **a** before consonant sounds and **an** before vowel sounds.\n\n## Examples\n\n- a book\n- an hour\n\n> Sound, not spelling, decides.\n\nInline \`code\` and a [reference link](#reference).`}
    />
  ),
};

export const CodeBlockFrame: Story = {
  render: () => (
    <Matrix maxWidth={640}>
      <State label="Authored code with language and copy" direction="column">
        <G.CodeBlock language="tsx" code={'import { CoreGrammarRoot } from "../common/index.js"\n\nexport const App = () => <CoreGrammarRoot>…</CoreGrammarRoot>'} lineNumbers={false} />
      </State>
      <State label="Single-line command (language badge hidden automatically)" direction="column">
        <G.CodeBlock language="sh" code="npm install @acme/ui" lineNumbers={false} />
      </State>
    </Matrix>
  ),
};

export const MarkdownTableFrame: Story = {
  render: () => (
    <G.MarkdownTableFrame>
      <table>
        <caption>Article choice</caption>
        <thead>
          <tr><th scope="col">Word</th><th scope="col">Article</th><th scope="col">Why</th></tr>
        </thead>
        <tbody>
          <tr><td>hour</td><td>an</td><td>Silent h</td></tr>
          <tr><td>university</td><td>a</td><td>Starts with a y sound</td></tr>
        </tbody>
      </table>
    </G.MarkdownTableFrame>
  ),
};

export const HorizontalScrollRegion: Story = {
  render: () => (
    <Matrix maxWidth={520}>
      <State label="Overflow needed (focusable scroll region)" direction="column">
        <G.HorizontalScrollRegion aria-label="Item cards" tabIndex={0}>
          <div style={{ display: 'flex', gap: '0.75rem', width: 'max-content' }}>
            {Array.from({ length: 8 }, (_, index) => (
              <G.SurfaceCard key={index} ariaLabel={`Item ${index + 1}`}><G.Text>Item {index + 1}</G.Text></G.SurfaceCard>
            ))}
          </div>
        </G.HorizontalScrollRegion>
      </State>
    </Matrix>
  ),
};

export const VerticalScrollRegion: Story = {
  render: () => (
    <Matrix maxWidth={420}>
      <State label="Contained scroll" direction="column">
        <div style={{ height: 180, display: 'flex' }}>
          <G.VerticalScrollRegion isScrollable aria-label="Activity" tabIndex={0}>
            {Array.from({ length: 12 }, (_, index) => (
              <G.Text key={index}>Activity item {index + 1}</G.Text>
            ))}
          </G.VerticalScrollRegion>
        </div>
      </State>
    </Matrix>
  ),
};


/** Two sources disagree on one fact: the question is the section's title, each quote names its source, the answers are a decision group. */
export const Contradiction: Story = {
  render: () => (
    <div style={{ maxWidth: '48rem' }}>
      <G.Section title="Is the starting capital 300 or 285 million?" description="Two sources give a different figure.">
        <G.Stack gap="row">
          <G.Cluster gap="row">
            <G.Quote source="Contract" byline="Page 2, signed 4 March" text={'The founders contribute a starting capital of 300 million.'} />
            <G.Quote source="Chat" byline="Chat, 09:12" text={'We transferred 285 million, the rest comes after the licence.'} />
          </G.Cluster>
          <G.Cluster gap="inline" justify="end">
            <G.Button variant="border" onPress={noop}>Ask later</G.Button>
            <G.Button variant="border" onPress={noop}>It is 285 million</G.Button>
            <G.Button variant="primary" onPress={noop}>It is 300 million</G.Button>
          </G.Cluster>
        </G.Stack>
      </G.Section>
    </div>
  ),
};

/** Something waits on a person's yes: what it is in the label, who and why in a description list, the commit named for the act. */
export const NeedsApproval: Story = {
  render: () => (
    <div style={{ maxWidth: '32rem' }}>
      <G.SurfaceCard label="Send the quotation to the customer">
        <G.Stack gap="row">
          <G.DescriptionList
            items={[
              { id: 'who', term: 'Asked by', description: 'Linh, sales' },
              { id: 'why', term: 'Why', description: 'The customer asked for the new price before Friday.' },
              { id: 'what', term: 'Amount', description: '48,000,000' },
            ]}
          />
          <G.Cluster gap="inline" justify="end">
            <G.Button variant="border" onPress={noop}>Not now</G.Button>
            <G.Button variant="border" onPress={noop}>Ask for changes</G.Button>
            <G.Button variant="primary" onPress={noop}>Approve and send</G.Button>
          </G.Cluster>
        </G.Stack>
      </G.SurfaceCard>
    </div>
  ),
};

/** A one-line command without `path` hides its language badge automatically (the Copy button stays); a multi-line block or a block with `path` keeps it. */
export const CodeBlockLanguageLabel: Story = {
  render: () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, inlineSize: 420 }}>
      <G.CodeBlock language="bash" code="npm install @acme/ui" lineNumbers={false} />
      <G.CodeBlock language="bash" path="scripts/install.sh" code="npm install @acme/ui" lineNumbers={false} />
      <G.CodeBlock language="bash" code={'cd app\nnpm run dev'} lineNumbers={false} />
    </div>
  ),
};

/* ---------- object cards ---------- */

const agentMenu: G.ItemMenu = {
  label: 'Actions for Sales assistant',
  entries: [{ kind: 'section', id: 'main', items: [{ id: 'pause', label: 'Pause', onAction: noop }, { id: 'remove', label: 'Remove', onAction: noop }] }],
};

const providerMenu: G.ItemMenu = {
  label: 'Actions for Google Drive',
  entries: [{ kind: 'section', id: 'main', items: [{ id: 'reconnect', label: 'Reconnect', onAction: noop }, { id: 'disconnect', label: 'Disconnect', onAction: noop }] }],
};

/** Three object cards in a grid: two tiles (an agent, a provider) and an approval body card, the recommended one drawn with the accent edge. */
export const ObjectCard: Story = {
  render: () => (
    <G.Grid kind="cards" columns={3}>
      <G.SurfaceCard
        kind="tile"
        name="Sales assistant"
        byline="Agent, answers in Vietnamese and English"
        mark={{ avatar: { name: 'Sales assistant', kind: 'agent' } }}
        description="Replies to quote requests on Zalo and Chat within a minute."
        badges={[{ label: 'Running', tone: 'info', isDot: true }, { label: '3 to approve', tone: 'warning' }]}
        action={{ label: 'Open', press: noop }}
        menu={agentMenu}
      />
      <G.SurfaceCard
        kind="tile"
        name="Google Drive"
        mark={{ icon: BookGlyph }}
        description="Reads the price lists and the contracts you share with the agents."
        badges={[{ label: 'Connected', tone: 'success', isDot: true }, { label: 'Read only', tone: 'muted' }]}
        action={{ label: 'Manage', press: noop }}
        menu={providerMenu}
      />
      <G.FeaturedSurface>
        <G.SurfaceCard
          ariaLabel="Refund approval"
          actions={(
            <G.Cluster gap="inline">
              <G.Button variant="primary" onPress={noop}>Approve refund</G.Button>
              <G.Button variant="border" onPress={noop}>Decline</G.Button>
            </G.Cluster>
          )}
        >
          <G.Stack gap="row">
            <G.Cluster gap="inline" justify="between">
              <G.Heading level={3}>Refund approval</G.Heading>
              <G.Badge tone="warning">Waiting 12 min</G.Badge>
            </G.Cluster>
            <G.Text tone="muted">The sales assistant asks to refund a paid order.</G.Text>
            <G.DescriptionList
              items={[
                { id: 'customer', term: 'Customer', description: 'Nguyen Thi Lan' },
                { id: 'order', term: 'Order', description: 'DH-1042' },
                { id: 'amount', term: 'Amount', description: '1,250,000 VND' },
                { id: 'reason', term: 'Reason', description: 'Delivered late' },
              ]}
            />
          </G.Stack>
        </G.SurfaceCard>
      </G.FeaturedSurface>
    </G.Grid>
  ),
};

ObjectCard.parameters = { ...{ layout: 'padded' }, ...ObjectCard.parameters };
