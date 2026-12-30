import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode, SVGProps } from 'react';
import { LoopNode, STEP_CARD, StepBar, StepCanvas, StepCard, StepJump, StepPort, StepShape, StepWire, loopNodeBox, loopNodePorts, stepBarPorts, stepBarSize, stepShapePorts, stepShapeSize, type LayoutPort, type StepCanvasNode, type StepCanvasWire } from '../core/ext/graph/index.js';
import { stepCardFrame } from '../core/ext/graph/stepCardLook.js';
import { stepJumpPorts } from '../core/ext/graph/steps/jumps.js';
import '../core/ext/graph/styles.css';
import * as G from '../common/index.js';
import { noop } from './fixtures.js';

/**
 * The states that reviews of real screens found wrong, each on its own so it is read at 390 and at 1440, in both families and both modes: the groups of a
 * sidebar, a switch that is off, columns of choices, a link among facts, the overlays, the agent marks, lists without a surface and the small ones after them.
 */
const meta: Meta = { title: 'Reviews/Faults', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const glyph = (d: string) => (props: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true" {...props}><path strokeLinecap="round" strokeLinejoin="round" d={d} /></svg>
);
const HomeGlyph = glyph('M3 11 12 4l9 7v9h-6v-6H9v6H3z');
const BoxGlyph = glyph('M4 7l8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4M12 11v10');
const GearGlyph = glyph('M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3');

const GROUPS: readonly G.SidebarGroup[] = [
  { id: 'work', label: 'Work', items: [{ id: 'home', label: 'Overview', source: HomeGlyph }, { id: 'orders', label: 'Orders', source: BoxGlyph, badge: 3 }] },
  { id: 'team', label: 'Team', items: [{ id: 'people', label: 'People', source: HomeGlyph }] },
  { id: 'manage', items: [{ id: 'settings', label: 'Settings', source: GearGlyph }] },
];

export const SidebarGroups: Story = {
  render: () => (
    <div style={{ height: 420, width: 256 }}>
      <G.Sidebar label="Places" groups={GROUPS} selectedKey="home" more={{ label: 'More', source: GearGlyph, groups: [{ id: 'm', items: [{ id: 'help', label: 'Help' }] }] }} />
    </div>
  ),
};

const Switches = () => (
  <G.Stack gap="row">
    <G.Switch label="Send a summary" description="Every morning" isSelected={false} onSelectedChange={noop} />
    <G.Switch label="Reply on holidays" description="With your away note" kind="compact" isSelected={false} onSelectedChange={noop} />
    <G.Switch label="Already on" description="Sent as it is" isSelected onSelectedChange={noop} />
  </G.Stack>
);

export const SwitchOff: Story = {
  render: () => (
    <G.Stack gap="section">
      <Switches />
      <G.SurfaceCard ariaLabel="In a card"><Switches /></G.SurfaceCard>
    </G.Stack>
  ),
};

const CHOICES = [{ value: 'a', label: 'Every morning' }, { value: 'b', label: 'Every Monday' }, { value: 'c', label: 'Never' }] as const;

export const ChoiceColumns: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.CheckboxGroup label="When to send" options={CHOICES} defaultValue={['a']} />
      <G.RadioGroup label="How often" appearance="plain" options={CHOICES} defaultValue="a" />
    </G.Stack>
  ),
};

export const FactsWithLink: Story = {
  render: () => (
    <G.DescriptionList
      items={[
        { id: 'code', term: 'Code', description: 'OR-2041' },
        { id: 'who', term: 'Customer', description: <G.Link href="#customer">Lan Pham</G.Link> },
        { id: 'file', term: 'File', description: <G.TextAction onPress={noop}>Open the file</G.TextAction> },
        { id: 'sum', term: 'Total', description: '1.250.000' },
      ]}
    />
  ),
};

export const AlertDialogEmptyBody: Story = {
  render: () => (
    <G.AlertDialog title="Remove the file?" description="It leaves every record that shows it." confirmLabel="Remove" cancelLabel="Keep it" onConfirm={async () => ({ ok: true }) as never} isOpen onOpenChange={noop}>
      {false}
    </G.AlertDialog>
  ),
};

export const RadioLogoAndIcon: Story = {
  render: () => (
    <G.RadioGroup
      label="Where from"
      options={[
        { value: 'claude', label: 'Claude', logo: 'claude' },
        { value: 'upload', label: 'A file of yours', icon: BoxGlyph },
        { value: 'hand', label: 'By hand', icon: GearGlyph },
        { value: 'shop', label: 'Hoa Moc Spa', avatar: { name: 'Hoa Moc Spa', shape: 'rounded' } },
      ]}
      defaultValue="upload"
    />
  ),
};

export const AgentMarks: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.Section
        kind="list"
        title="Agents"
        empty={null}
        items={[
          { id: 'tile', title: 'Booking agent', description: 'The tinted tile of the agent', leading: { icon: GearGlyph, tone: 'accent' } },
          { id: 'mark', title: 'Care agent', description: 'A small agent mark', leading: { size: 'sm', avatar: { name: 'Care agent', kind: 'agent', mark: { logo: <GearGlyph />, tone: 'accent' } } } },
          { id: 'shop', title: 'Hoa Moc Spa', description: 'The letter tile of a workspace', leading: { avatar: { name: 'Hoa Moc Spa', shape: 'rounded' } } },
          { id: 'logo', title: 'Facebook', description: 'A provider keeps its bare logo', leading: { size: 'sm', avatar: { name: 'Facebook', mark: { logo: <G.BrandMark name={G.facebookLogo} /> } } } },
        ]}
      />
      <G.Cluster gap="inline">
        <G.Avatar size="sm" name="Care agent" kind="agent" mark={{ logo: <GearGlyph />, tone: 'accent' }} />
        <G.Text>Care agent</G.Text>
      </G.Cluster>
    </G.Stack>
  ),
};

export const BareList: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.Section kind="list" title="Read only" empty={null} items={[{ id: 'a', title: 'Opening hours', description: '08:00 to 20:00' }, { id: 'b', title: 'Address', description: '12 Nguyen Hue' }]} />
      <G.SurfaceCard ariaLabel="In a card">
        <G.Section kind="list" title="Inside a card" empty={null} items={[{ id: 'a', title: 'Opening hours', description: '08:00 to 20:00' }]} />
      </G.SurfaceCard>
    </G.Stack>
  ),
};

export const DialogFootWrapped: Story = {
  render: () => (
    <G.Dialog
      title="Save the changes?"
      isOpen
      onOpenChange={noop}
      footer={(
        <G.Cluster gap="inline" justify="end">
          <G.Button variant="border" onPress={noop}>Cancel</G.Button>
          <G.Button variant="primary" onPress={noop}>Save</G.Button>
        </G.Cluster>
      )}
    >
      <G.Text>Two prices changed.</G.Text>
    </G.Dialog>
  ),
};

export const DrawerBodyWithHeading: Story = {
  render: () => (
    <G.Drawer title="Order OR-2041" closeLabel="Close" isOpen onOpenChange={noop}>
      <G.Section title="Delivery"><G.Text>Tomorrow before noon.</G.Text></G.Section>
    </G.Drawer>
  ),
};

export const QuietAlertAct: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.Alert tone="negative" title="The channel stopped" description="Sign in again to receive messages." action={{ label: 'Sign in again', onAction: noop, isSecondary: true }} />
      <G.Cluster gap="inline"><G.Button variant="primary" onPress={noop}>Publish</G.Button></G.Cluster>
    </G.Stack>
  ),
};

const NoBar = () => <div />;

export const ShellEmptyBar: Story = {
  parameters: { grammar: { bleed: true } },
  render: () => (
    <G.WorkspaceShell primaryLabel="Page" primary={<G.Text>A page whose bottom bar has nothing to show.</G.Text>} compactNavigation={<NoBar />} compactNavigationLabel="Places" />
  ),
};

export const ComposerQuietSend: Story = {
  render: () => <G.Textarea label="Message" isLabelHidden defaultValue="On my way" send={{ label: 'Send', onPress: noop, isSecondary: true }} />,
};

export const InlineDialog: Story = {
  render: () => <G.Dialog title="Saved" presentation="inline" isOpen><G.Text>Done.</G.Text></G.Dialog>,
};

export const AlertTwoActs: Story = {
  render: () => <G.Alert tone="cautionary" title="Two drafts wait" actions={[{ label: 'Review', onAction: noop }, { label: 'Later', onAction: noop }]} />,
};

export const TruncatedNameInRow: Story = {
  render: () => (
    <div style={{ width: 240 }}>
      <G.Cluster gap="inline" wrap={false}>
        <G.Text overflow="truncate">A very long page name that cannot stand on one line of a phone bar</G.Text>
        <G.Button variant="border" onPress={noop}>Edit</G.Button>
      </G.Cluster>
    </div>
  ),
};

export const WholeDescription: Story = {
  render: () => (
    <G.Section
      kind="list"
      title="Findings"
      empty={null}
      items={[{ id: 'f', title: 'One finding', descriptionLines: 'wrap', description: 'The price on the card and the price on the page differ. The older one is read from a copy that no save refreshes, so a change shows only after a day. Read both from the one record, and drop the copy. Until then the page says which of the two it shows.' }]}
    />
  ),
};

export const ImageWithoutSource: Story = {
  render: () => <div style={{ width: 200 }}><G.Image src="" alt="No picture yet" ratio="4:3" /></div>,
};

/** One form of a step with a wire at every port: out of each way out to a mark beyond it, into its entry from a mark above it. */
type Form = { readonly id: string; readonly width: number; readonly height: number; readonly ports: readonly LayoutPort[]; readonly draw: (port: (p: LayoutPort) => ReactNode) => ReactNode };

const FORMS: readonly Form[] = [
  {
    id: 'card', width: STEP_CARD.width, height: 120, ports: [{ id: 'in', side: 'NORTH', at: { x: 98, y: 0 } }, { id: 'out', side: 'SOUTH', at: { x: 98, y: 120 } }],
    draw: (port) => (
      <div {...stepCardFrame(undefined, false)} style={{ position: 'relative', display: 'flex', inlineSize: STEP_CARD.width, blockSize: 120, boxSizing: 'border-box', borderRadius: 12 }}>
        <StepCard kind="branch" kindLabel="Branch" title="By kind" rows={[{ id: 'a', label: 'New', tone: 'main' }, { id: 'b', label: 'Known', tone: 'main' }]} renderPort={(row) => port({ id: `row:${row.id}`, side: 'EAST' })} />
        {(['in', 'out'] as const).map((id) => <span key={id} className="starci-step-shape-port" style={{ insetInlineStart: 98, insetBlockStart: id === 'in' ? 0 : 120 }}>{port({ id, side: id === 'in' ? 'NORTH' : 'SOUTH' })}</span>)}
      </div>
    ),
  },
  { id: 'if', ...stepShapeSize('if'), ports: stepShapePorts('if'), draw: (port) => <StepShape shape="if" title="In stock?" renderPort={port} /> },
  { id: 'bar', ...stepBarSize('split', 2), ports: stepBarPorts('split', 2), draw: (port) => <StepBar look="split" count={2} label="At once" renderPort={port} /> },
  { id: 'loop', ...loopNodeBox(), ports: loopNodePorts('until'), draw: (port) => <LoopNode stepId="loop" variant="until" title="Ask again" line="Until answered" openLabel="Open" renderPort={port} /> },
  { id: 'jump', width: 132, height: 72, ports: stepJumpPorts('WEST'), draw: (port) => <StepJump targetId="card" title="By kind" backLabel="Back" side="WEST" renderPort={port} /> },
];

const Mark = ({ port }: { readonly port: LayoutPort }) => <div style={{ position: 'relative', inlineSize: 8, blockSize: 8 }}><StepPort port={port} /></div>;
const AWAY = 36;

const dots = (editable: boolean) => {
  const nodes: StepCanvasNode[] = [];
  const wires: StepCanvasWire[] = [];
  let x = 0;
  for (const form of FORMS) {
    const at = { x, y: 80 };
    x += form.width + 140;
    nodes.push({ id: form.id, position: at, width: form.width, height: form.height, draw: () => form.draw((p) => <StepPort port={p} editable={editable} />) });
    const rows: readonly LayoutPort[] = form.id === 'card' ? [0, 1].map((i) => ({ id: `row:${i === 0 ? 'a' : 'b'}`, side: 'EAST', at: { x: form.width, y: 56 + 32 * i + 16 } })) : [];
    for (const p of [...form.ports, ...rows]) {
      const from = { x: at.x + (p.at?.x ?? 0), y: at.y + (p.at?.y ?? 0) };
      const step = p.side === 'NORTH' ? { x: 0, y: -1 } : p.side === 'SOUTH' ? { x: 0, y: 1 } : p.side === 'WEST' ? { x: -1, y: 0 } : { x: 1, y: 0 };
      const to = { x: from.x + step.x * AWAY, y: from.y + step.y * AWAY };
      const enters = p.id.startsWith('in');
      const mark = `${form.id}-${p.id}`;
      nodes.push({ id: mark, position: { x: to.x - 4, y: to.y - 4 }, width: 8, height: 8, draw: () => <Mark port={{ id: enters ? 'out' : 'in', side: p.side === 'NORTH' ? 'SOUTH' : p.side === 'SOUTH' ? 'NORTH' : p.side === 'EAST' ? 'WEST' : 'EAST' }} /> });
      const run = form.id === 'if' ? ('taken' as const) : undefined;
      wires.push(enters
        ? { id: mark, source: mark, sourcePort: 'out', target: form.id, targetPort: p.id, draw: () => <StepWire points={[to, from]} editable={editable} /> }
        : { id: mark, source: form.id, sourcePort: p.id, target: mark, targetPort: 'in', draw: () => <StepWire points={[from, to]} editable={editable} {...(run === undefined ? {} : { run, toward: 'waiting' as const })} /> });
    }
  }
  return (
    <div style={{ blockSize: 320 }}>
      <StepCanvas nodes={nodes} wires={wires} editable={editable} />
    </div>
  );
};

export const PortDotsReading: Story = { parameters: { grammar: { bleed: true } }, render: () => dots(false) };
export const PortDotsEditing: Story = { parameters: { grammar: { bleed: true } }, render: () => dots(true) };
