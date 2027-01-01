import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';
import { useState, type ReactNode } from 'react';
import * as G from '../common/index.js';
import { BellGlyph, BookGlyph, HomeGlyph, Matrix, State, UserGlyph, familyScope, noop } from './fixtures.js';

/**
 * The one empty state: a centred stack of media, title, description and actions (one primary, at most one secondary). The media follows the
 * scope of the state: an in-page state (`scope="region"`, the default) wears an icon on a soft brand-tone circle; a page-level state
 * (`scope="page"`: first visit, empty page, paywall, a record that is gone) an icon too. Only the two pages Next.js falls back to, an address nothing answers and
 * the whole app gone, wear a decorative illustration, 160px at 1440 and 120px below 48rem.
 */
const meta: Meta = { title: 'Media/Empty state', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

/** An in-page state: an icon on the accent soft circle, a no-match after a filter, a primary and a secondary action. */
export const RegionState: Story = {
  render: () => (
    <Matrix maxWidth={560}>
      <State label="empty list: icon, title, description, one primary" direction="column">
        <G.EmptyNotice message="No customers yet" description="Add the first customer to see them here." media={{ icon: BookGlyph }} actionLabel="Add customer" onAction={noop} />
      </State>
      <State label="no match after a filter: primary and secondary" direction="column">
        <G.EmptyNotice message="No results for these filters" description="Try a wider date range." actionLabel="Clear filters" actionVariant="border" onAction={noop} secondary={{ label: 'Change the range', onPress: noop }} />
      </State>
    </Matrix>
  ),
};

/** A page-level state: the subject's icon over the title, the description and the actions. */
export const PageState: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <G.StaticsProvider baseUrl="/media">
      <G.EmptyNotice
        scope="page"
        message="Welcome. Nothing here yet"
        description="Create your first project to start."
        media={{ icon: BookGlyph }}
        actionLabel="Create a project"
        onAction={noop}
        secondary={{ label: 'Read the guide', href: '#guide' }}
      />
    </G.StaticsProvider>
  ),
};

/** The two system pages whose picture does not come: the icon of the reason stands in its place, for a file that fails and for a key nothing resolves. */
export const PageStateWithoutArt: Story = {
  parameters: { grammar: { catalog: true } },
  render: () => (
    <Matrix maxWidth={560}>
      <State label="scope page, an icon" direction="column">
        <G.EmptyNotice scope="page" message="This page could not be found" description="Check the address, or go back." media={{ icon: BookGlyph }} actionLabel="Back to the home page" actionHref="/" />
      </State>
      <State label="404, the picture fails to load: the missing mark" direction="column">
        <G.EmptyNotice scope="page" message="Page not found" description="The address you opened does not exist or has moved." media={{ systemPage: 'not-found', illustration: { src: '/media/missing.svg' } }} actionLabel="Back to the home page" actionHref="/" />
      </State>
      <State label="500, a statics key with no provider above it: the failed mark" direction="column">
        <G.EmptyNotice scope="page" message="Something went wrong" description="Try again in a moment." media={{ systemPage: 'server-error', illustration: { staticsKey: 'missing.svg' } }} actionLabel="Back to the home page" actionHref="/" secondary={{ label: 'Try again', onPress: noop }} />
      </State>
      <State label="500, the picture fails to load: the failed mark" direction="column">
        <G.EmptyNotice scope="page" message="Something went wrong" description="Try again in a moment." media={{ systemPage: 'server-error', illustration: { src: '/media/missing.svg' } }} actionLabel="Back to the home page" actionHref="/" secondary={{ label: 'Try again', onPress: noop }} />
      </State>
    </Matrix>
  ),
};

/** The not-found page every web app carries (gallery screen errors/not-found): the page-level state with one way home. */
export const NotFoundPage: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <G.StaticsProvider baseUrl="/media">
      <G.EmptyNotice scope="page" message="Page not found" description="The address you opened does not exist or has moved." media={{ systemPage: 'not-found', illustration: { staticsKey: 'art-square.svg' } }} actionLabel="Back to the home page" actionHref="/" />
    </G.StaticsProvider>
  ),
};

/** The last failure (gallery screen errors/server-error): the whole app is gone, its frame too. The one failure with a picture; home as the primary, retry as the secondary. */
export const ServerErrorPage: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <G.StaticsProvider baseUrl="/media">
      <G.EmptyNotice scope="page" message="Something went wrong" description="We could not show this page. You can try again or go back to the home page." media={{ systemPage: 'server-error', illustration: { staticsKey: 'art-square.svg' } }} actionLabel="Back to the home page" actionHref="/" secondary={{ label: 'Try again', onPress: noop }} />
    </G.StaticsProvider>
  ),
};

const FIRST_RUN_STEPS: ReadonlyArray<G.EmptyNoticeStep> = [
  { id: 'drive', label: 'Connect your Google Drive', description: 'Your files stay where they are.', isDone: true },
  { id: 'sheet', label: 'Pick the customer sheet', description: 'The first row holds the column names.' },
  { id: 'invite', label: 'Invite your team' },
];

/**
 * A first-run notice with numbered steps, two to five. A finished step wears a check, the first OPEN step is the current one (the accent number) and carries the
 * notice's one primary action under its words, and the later steps are grey numbers. The steps read from the start edge inside the centred stack.
 */
export const FirstRunSteps: Story = {
  play: async ({ canvasElement }) => {
    const steps = [...canvasElement.querySelectorAll('.starci-core-notice-step')];
    await expect(steps.length).toBeGreaterThan(0);
    // the mark stands on the first line of the step's title
    for (const step of steps) {
      const mark = step.querySelector('.starci-core-accordion-step')?.getBoundingClientRect();
      const title = step.querySelector('.starci-core-notice-step-body')?.firstElementChild;
      if (mark === undefined || title == null) throw new Error('a step without its mark or its title');
      const line = title.getBoundingClientRect().top + Number.parseFloat(getComputedStyle(title).lineHeight) / 2;
      await expect(Math.abs((mark.top + mark.bottom) / 2 - line)).toBeLessThanOrEqual(1.5);
    }
  },
  render: () => (
    <Matrix maxWidth={560}>
      <State label="steps: one done, the second carries the action" direction="column">
        <G.EmptyNotice message="Set up your workspace" description="Three steps and your customers appear here." media={{ icon: BookGlyph }} steps={FIRST_RUN_STEPS} actionLabel="Pick the sheet" onAction={noop} secondary={{ label: 'Skip for now', onPress: noop }} />
      </State>
      <State label="every step done: the action stands where a plain notice draws it" direction="column">
        <G.EmptyNotice message="All set up" steps={FIRST_RUN_STEPS.slice(0, 2).map((step) => ({ ...step, isDone: true }))} actionLabel="Open the customers" actionVariant="border" onAction={noop} />
      </State>
    </Matrix>
  ),
};

/** The good-news state: nothing needs the reader. A success mark, the words, and no action (the type refuses every action prop on it). */
export const AllClear: Story = {
  render: () => (
    <Matrix maxWidth={560}>
      <State label="all clear: success mark, no action" direction="column">
        <G.EmptyNotice isAllClear message="You are all caught up" description="Nothing is waiting for your approval." />
      </State>
    </Matrix>
  ),
};

const CENTRED_PLACES: ReadonlyArray<G.BottomNavItem> = [
  { id: 'office', label: 'Office', source: BellGlyph },
  { id: 'overview', label: 'Overview', source: HomeGlyph },
  { id: 'leads', label: 'Leads', source: UserGlyph },
];

const CENTRED_GROUPS: ReadonlyArray<G.SidebarGroup> = [{ id: 'main', items: CENTRED_PLACES.map(({ id, label, source }) => ({ id, label, source })) }];

/** The app shell a page-level state stands in: the top bar, the sidebar (wide) or the bottom navigation (phone), one viewport tall. */
const CentredShell = ({ globals, page, selected = 'leads' }: { readonly globals: Readonly<Record<string, unknown>>; readonly page: G.WorkspaceShellProps['primary']; readonly selected?: string | null }) => (
  <G.GrammarRoot {...familyScope(globals)}>
    <G.StaticsProvider baseUrl="/media">
      <G.WorkspaceShell
        viewport="fixed"
        header={<G.TopBar position="static" brand={<G.IdentityLockup title="Studio" subtitle="Owner" />} actions={<G.Avatar name="Alex Morgan" size="md" onPress={() => undefined} />} />}
        navigation={<G.Sidebar label="Workspace" groups={CENTRED_GROUPS} {...(selected === null ? {} : { selectedKey: selected })} />}
        navigationLabel="Workspace navigation"
        navigationTrack="intrinsic"
        navigationVisibility="wide"
        primaryLabel="Leads"
        primary={page}
        compactNavigation={<G.BottomNav items={CENTRED_PLACES} {...(selected === null ? {} : { selectedKey: selected })} onAction={noop} />}
        compactNavigationLabel="Workspace places"
      />
    </G.StaticsProvider>
  </G.GrammarRoot>
);

/**
 * PAGE EMPTY STATE CENTRED: a page-level state fills the page BODY, from under the page header down to the viewport bottom (less the phone's
 * bottom navigation and the page's bottom step), and its stack sits in the body's middle on both axes, with no scroll, at 1440 and at 390, on a tall
 * or a short viewport. Taller content grows it and the page scrolls. Resize the canvas height:
 * the art, the words and the actions stay in the middle of the space under the header.
 */
export const PageEmptyStateCentred: Story = {
  name: 'Page empty state centred',
  parameters: { layout: 'fullscreen', grammar: { bleed: true } },
  render: (_, { globals }) => (
    <CentredShell
      globals={globals}
      page={(
        <G.Page header={{ breadcrumbs: { label: 'Breadcrumb', items: [{ id: 'home', label: 'Workspace', href: '#home' }, { id: 'leads', label: 'Leads' }] }, title: 'Leads' }}>
          <G.EmptyNotice
            scope="page"
            message="No leads yet"
            description="Connect a messaging channel so leads come in on their own, or add the first one by hand."
            media={{ icon: BookGlyph }}
            actionLabel="Add lead"
            onAction={noop}
            secondary={{ label: 'Connect a channel', href: '#connect' }}
          />
        </G.Page>
      )}
    />
  ),
};

/** An address nothing answers, in the app's frame: Next.js falls back to `not-found.tsx`, so it wears the picture. No place of the menu is current. */
export const AddressNotFoundInsideFrame: Story = {
  name: 'Address not found inside the app frame',
  parameters: { layout: 'fullscreen', grammar: { bleed: true } },
  render: (_, { globals }) => (
    <CentredShell
      globals={globals}
      selected={null}
      page={(
        <G.Page>
          <G.EmptyNotice scope="page" message="There is no page here" description="The address is wrong, or the page has moved." media={{ systemPage: 'not-found', illustration: { staticsKey: 'art-square.svg' } }} actionLabel="Back to the home page" actionHref="/" />
        </G.Page>
      )}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[data-grammar-system-page="not-found"]')).not.toBeNull();
  },
};

/** The ordinary 404: the page is there, the lead it was asked for is not. The icon of the reason and the way back to the list, never the picture. */
export const RecordMissingInsideFrame: Story = {
  name: 'Record missing inside the app frame',
  parameters: { layout: 'fullscreen', grammar: { bleed: true } },
  render: (_, { globals }) => (
    <CentredShell
      globals={globals}
      page={(
        <G.Page>
          <G.EmptyNotice scope="page" isError reason="missing" message="This lead is no longer here" description="It was deleted, or the link is old." secondary={{ label: 'Back to the leads', href: '#leads' }} />
        </G.Page>
      )}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[data-grammar-error-reason="missing"]')).not.toBeNull();
    await expect(canvasElement.querySelector('[data-grammar-notice-art]')).toBeNull();
  },
};

/** One page that failed while the frame round it still stands (a route's error boundary): the icon of the reason, retry and the way home, never the picture of a system page. */
export const PageFailedInsideFrame: Story = {
  name: 'Page failed inside the app frame',
  parameters: { layout: 'fullscreen', grammar: { bleed: true } },
  render: (_, { globals }) => (
    <CentredShell
      globals={globals}
      page={(
        <G.Page header={{ title: 'Leads' }}>
          <G.EmptyNotice
            scope="page"
            isError
            reason="failed"
            message="This page could not be shown"
            description="The rest of the app still works. Try again, or go back to the home page."
            actionLabel="Try again"
            onAction={noop}
            secondary={{ label: 'Back to the home page', href: '/' }}
          />
        </G.Page>
      )}
    />
  ),
};

/**
 * The same state in a pane of a workspace page (a Studio pane with nothing to show): the pane owns the height, the pane section grows and centres
 * the state in the pane, and no viewport floor pushes it past the pane's foot.
 */
export const PageEmptyStateCentredInPane: Story = {
  name: 'Page empty state centred in a pane',
  parameters: { layout: 'fullscreen', grammar: { bleed: true } },
  render: (_, { globals }) => (
    <CentredShell
      globals={globals}
      page={(
        <G.Page chrome="panes" header={{ breadcrumbs: { label: 'Breadcrumb', items: [{ id: 'home', label: 'Workspace', href: '#home' }, { id: 'studio', label: 'Studio' }] } }}>
          <G.PaneGrid label="Studio" areas={{ base: ['room'], medium: ['list room'] }} columns={{ base: ['fill'], medium: ['standard', 'fill'] }}>
            <G.Pane area="list" content="full" label="Sessions">
              <G.PaneSection><G.EmptyNotice mark="none" message="No sessions yet" /></G.PaneSection>
            </G.Pane>
            <G.Pane area="room" label="Session">
              <G.PaneSection align="center" grow>
                <G.EmptyNotice
                  scope="page"
                  message="Connect an AI first"
                  description="Pair your computer, or paste an API key."
                  media={{ icon: BookGlyph }}
                  actionLabel="Pair your computer"
                  onAction={noop}
                  secondary={{ label: 'Use an API key', onPress: noop }}
                />
              </G.PaneSection>
            </G.Pane>
          </G.PaneGrid>
        </G.Page>
      )}
    />
  ),
};

/** One pane beside a list, as an app writes it: no `align`, no `scope`. A page of panes takes the grid itself as its child, so this is a function. */
const lonePane = (name: string, isScrolling: boolean, children: ReactNode) => (
  <G.PaneGrid label={name} areas={{ base: ['read'], medium: ['list read'] }} columns={{ base: ['fill'], medium: ['standard', 'fill'] }}>
    <G.Pane area="list" content="full" label="Notes">
      <G.PaneSection><G.EmptyNotice mark="none" message="No note matches" /></G.PaneSection>
    </G.Pane>
    <G.Pane area="read" content="full" label={name}>
      {isScrolling ? <G.PaneSection scroll={{ label: name }}>{children}</G.PaneSection> : <G.PaneSection grow>{children}</G.PaneSection>}
    </G.Pane>
  </G.PaneGrid>
);

/** The distance between the middle of the notice's own stack and the middle of its pane, in px. */
const offMiddle = (canvas: HTMLElement): number => {
  const notice = canvas.querySelector('.starci-core-empty-notice:not([data-grammar-empty-mark="none"])');
  // on a phone the panes stack with no height of their own: the space down to the bottom navigation is the pane's
  const pane = notice?.closest('.starci-core-pane');
  const foot = window.innerWidth < 768 ? canvas.querySelector('[data-grammar-bottom-chrome="true"]')?.getBoundingClientRect().top : undefined;
  if (notice == null || pane == null) throw new Error('no notice in a pane');
  const parts = [...notice.children].map((part) => part.getBoundingClientRect());
  const box = pane.getBoundingClientRect();
  return Math.abs((Math.min(...parts.map((part) => part.top)) + Math.max(...parts.map((part) => part.bottom))) / 2 - (box.top + (foot ?? box.bottom)) / 2);
};

const loneStory = (name: string, isScrolling: boolean, notice: ReactNode): Story => ({
  name,
  parameters: { layout: 'fullscreen', grammar: { bleed: true } },
  render: (_, { globals }) => (
    <CentredShell globals={globals} page={<G.Page chrome="panes" header={{ breadcrumbs: { label: 'Breadcrumb', items: [{ id: 'notes', label: 'Notes' }] } }}>{lonePane('Note', isScrolling, notice)}</G.Page>} />
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(offMiddle(canvasElement)).toBeLessThanOrEqual(24));
  },
});

/** A notice alone in a big pane stands in its middle by itself: nothing picked, nothing yet. A list's no-match beside it stays one line at the top. */
export const LoneNoticeCentredInPane: Story = loneStory('Lone notice centred in a pane', false, <G.EmptyNotice message="Pick a note to open" description="Pick a note on the left." media={{ icon: BookGlyph }} />);

/** The same in a band that scrolls. */
export const LoneNoticeCentredInScrollBand: Story = loneStory('Lone notice centred in a scroll band', true, <G.EmptyNotice message="Pick a note to open" description="Pick a note on the left." media={{ icon: BookGlyph }} />);

/** A failed read that takes the whole pane stands where the empty one does. */
export const LoneFailureCentredInPane: Story = loneStory('Lone failure centred in a pane', false, <G.EmptyNotice isError message="The note did not load" actionLabel="Try again" onAction={noop} />);

/** A drawer whose body holds one notice, and how far that notice's stack stands from the body's middle. */
const drawerStory = (name: string, placement: G.DrawerPlacement, children: ReactNode): Story => ({
  name,
  parameters: { layout: 'fullscreen' },
  render: () => <G.Drawer title="Version history" description="Every approval makes a new version." closeLabel="Close" placement={placement} isOpen onOpenChange={noop}>{children}</G.Drawer>,
  play: async () => {
    await waitFor(() => {
      const body = document.querySelector('.starci-core-drawer > .starci-core-overlay-body');
      const notice = body?.querySelector('.starci-core-empty-notice');
      if (body == null || notice == null) throw new Error('no notice in a drawer');
      const parts = [...notice.children].map((part) => part.getBoundingClientRect());
      const box = body.getBoundingClientRect();
      const [top, bottom] = [Math.min(...parts.map((part) => part.top)), Math.max(...parts.map((part) => part.bottom))];
      void expect(Math.abs((top + bottom) / 2 - (box.top + box.bottom) / 2)).toBeLessThanOrEqual(2);
      // a side drawer is as tall as the window; a sheet is as tall as its content, so only the notice's own inset stands round it
      if (placement === 'bottom') void expect(box.height).toBeLessThan(bottom - top + 80);
      else void expect(box.height).toBeGreaterThan(window.innerHeight / 2);
    });
  },
});

/** Nothing yet, as the `empty` of the drawer's one list: the middle of the body. */
export const LoneNoticeCentredInDrawer: Story = drawerStory('Lone notice centred in a drawer', 'right', <G.Section kind="list" ariaLabel="Versions" items={[]} empty={<G.EmptyNotice message="No version yet" />} />);

/** A failed read straight in the body stands in the same place. */
export const LoneFailureCentredInDrawer: Story = drawerStory('Lone failure centred in a drawer', 'right', <G.EmptyNotice isError message="The versions did not load" actionLabel="Try again" onAction={noop} />);

/** A bottom sheet is as tall as its content, so the notice adds no height to it. */
export const LoneNoticeCompactInSheet: Story = drawerStory('Lone notice compact in a sheet', 'bottom', <G.EmptyNotice message="No version yet" />);

/** A tall head (a description, two commands, tabs) over panes that swap on a phone: the notice still stands in the middle of the space left, above the bottom navigation. */
export const LoneNoticeUnderATallHead: Story = {
  name: 'Lone notice under a tall head',
  parameters: { layout: 'fullscreen', grammar: { bleed: true } },
  render: (_, { globals }) => (
    <CentredShell
      globals={globals}
      page={(
        <G.Page
          chrome="panes"
          header={{
            breadcrumbs: { label: 'Breadcrumb', items: [{ id: 'home', label: 'Studio', href: '#home' }, { id: 'notes', label: 'Knowledge' }] },
            title: 'Knowledge',
            description: '0 notes, nothing to approve',
            actions: <><G.Button variant="border" onPress={noop}>Try a question</G.Button><G.Button variant="primary" onPress={noop}>New note</G.Button></>,
            tabs: { label: 'Views', items: [{ id: 'notes', label: 'Notes' }, { id: 'graph', label: 'Graph' }, { id: 'facts', label: 'Facts' }], selectedKey: 'notes', onSelect: noop },
          }}
        >
          {lonePane('Note', false, <G.EmptyNotice message="No notes yet" description="Add a price list, a policy or a help page so the agent answers right." media={{ icon: BookGlyph }} actionVariant="border" actionLabel="Add a source" onAction={noop} />)}
        </G.Page>
      )}
    />
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(offMiddle(canvasElement)).toBeLessThanOrEqual(24));
  },
};

const SwappedPanes = ({ globals }: { readonly globals: Readonly<Record<string, unknown>> }) => {
  const [isReading, setReading] = useState(false);
  return (
    <CentredShell
      globals={globals}
      page={(
        <G.Page chrome="panes" header={{ breadcrumbs: { label: 'Breadcrumb', items: [{ id: 'notes', label: 'Notes' }] }, title: 'Notes', actions: <G.Button variant="border" onPress={() => { setReading(true); }}>Read</G.Button> }}>
          <G.PaneGrid label="Notes" areas={{ base: [isReading ? 'read' : 'list'], medium: ['list read'] }} columns={{ base: ['fill'], medium: ['standard', 'fill'] }}>
            <G.Pane area="list" content="full" label="List"><G.PaneSection><G.EmptyNotice mark="none" message="No note matches" /></G.PaneSection></G.Pane>
            <G.Pane area="read" content="full" label="Note"><G.PaneSection grow><G.EmptyNotice message="No notes yet" description="Add a price list." media={{ icon: BookGlyph }} /></G.PaneSection></G.Pane>
          </G.PaneGrid>
        </G.Page>
      )}
    />
  );
};

/** A pane that a phone shows only later: the notice in it is measured when it appears, not while it had no box, so it stands in the middle and not a head lower. */
export const LoneNoticeShownLater: Story = {
  name: 'Lone notice in a pane shown later',
  parameters: { layout: 'fullscreen', grammar: { bleed: true } },
  render: (_, { globals }) => <SwappedPanes globals={globals} />,
  play: async ({ canvasElement }) => {
    const read = [...canvasElement.querySelectorAll('button')].find((button) => button.textContent === 'Read');
    read?.click();
    await new Promise((resolve) => { setTimeout(resolve, 400); });
    await waitFor(() => expect(offMiddle(canvasElement)).toBeLessThanOrEqual(24));
  },
};

/** Why there is nothing to show: one mark per reason, chosen by Grammar (`ErrorReason`). While the browser is offline, `failed` draws the offline mark. */
export const ReadFailedByReason: Story = {
  parameters: { grammar: { catalog: true } },
  render: () => (
    <Matrix maxWidth={560}>
      <State label="failed (default)" direction="column"><G.EmptyNotice isError message="The list did not load" actionLabel="Try again" onAction={noop} /></State>
      <State label="offline" direction="column"><G.EmptyNotice isError reason="offline" message="You are offline" description="Check your connection, then try again." actionLabel="Try again" onAction={noop} /></State>
      <State label="forbidden" direction="column"><G.EmptyNotice isError reason="forbidden" message="You cannot see this list" description="Ask the workspace owner for access." /></State>
      <State label="missing" direction="column"><G.EmptyNotice isError reason="missing" message="This lead no longer exists" secondary={{ label: 'Back to leads', href: '#leads' }} /></State>
    </Matrix>
  ),
};

/** A page that failed, with the code a person gives when they ask for help: the last line under the buttons, copied by its icon. */
export const FailedPageWithCode: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <G.EmptyNotice
      scope="page"
      isError
      message="This page did not open"
      description="Your data is safe."
      actionLabel="Try again"
      onAction={noop}
      secondary={{ label: 'Back to the home page', href: '/' }}
      code={{ label: 'Error code', value: '4F9A-2C1B', copyLabel: 'Copy the error code', copiedLabel: 'Copied', copyErrorLabel: 'The code was not copied' }}
    />
  ),
};

/** What the page draws under a page-level state stays in view: the notice gives it its height instead of pushing it under the fold. */
export const PageStateWithLinksBelow: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <G.Page measure="reading">
      <G.Stack gap="region">
        <G.EmptyNotice scope="page" message="Page not found" description="The address you opened does not exist or has moved." media={{ icon: BookGlyph }} actionLabel="Back to the home page" actionHref="/" />
        <G.Section kind="list" title="Or go to" items={[{ id: 'home', title: 'Overview', href: '#home' }, { id: 'work', title: 'Approvals', href: '#work' }]} empty={null} />
      </G.Stack>
    </G.Page>
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const list = canvasElement.querySelector('.starci-core-section-list')?.getBoundingClientRect();
      if (list === undefined) throw new Error('The links under the state are missing');
      void expect(list.bottom).toBeLessThanOrEqual(window.innerHeight);
    });
  },
};
