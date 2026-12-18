import type { Meta, StoryObj } from '@storybook/react-vite';
import type { CSSProperties, ReactNode } from 'react';
import * as G from '../common/index.js';
import { EllipsisGlyph, Matrix, State, familyScope } from './fixtures.js';

/**
 * THE SIX CORNER ROLES (src/common/ramps.css "CORNERS", contexts ui/presentation.md RADIUS-1 to RADIUS-8). An app tunes one knob,
 * HeroUI's `--radius`; every corner of the Grammar is one of six roles derived from it. Each swatch is drawn at its role and named with
 * its token and its value at `--radius` 8px, beside the real parts that take it; the nesting example is a 12 panel with 4 padding that
 * holds 8 options; the last row draws the same parts under a Grammar root whose `--radius` is 4px, so every role moves with the knob.
 */
const meta: Meta = { title: 'Foundations/Radius' };
export default meta;
type Story = StoryObj;

const ROLES = [
  { role: 'round', value: '50%', parts: 'Avatar, IconTile, IconButton, number tiles, status dots' },
  { role: 'pill', value: '999px', parts: 'every Button, Switch, suggestion pill, Button skeleton' },
  { role: 'surface', value: '1.5 x radius = 12', parts: 'every input and choice, every card and panel, Alert, Toast, code block, media' },
  { role: 'item', value: '1 x radius = 8', parts: 'a row inside a surface: nav item, menu and select option, hover fill, skeleton line' },
  { role: 'overlay', value: '2 x radius = 16', parts: 'Dialog, Drawer, the phone bottom sheet, the command palette' },
  { role: 'chip', value: '6px, fixed', parts: 'Chip and Badge, Kbd, inline code, Checkbox' },
] as const;

/** Story chrome: a swatch at one role, sized like the part it stands for. */
const swatch = (role: string): CSSProperties => ({
  inlineSize: role === 'pill' ? '6rem' : '3rem',
  blockSize: role === 'pill' ? '2.5rem' : '3rem',
  flex: 'none',
  border: '2px solid var(--foreground)',
  borderRadius: `var(--grammar-radius-${role})`,
  background: 'var(--surface-secondary)',
});

const Roles = () => (
  <div data-story-radius-roles="true" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(18rem, 1fr))', gap: 'var(--grammar-row-gap)' }}>
    {ROLES.map(({ role, value, parts }) => (
      <div key={role} data-story-radius-role={role} style={{ display: 'flex', alignItems: 'center', gap: 'var(--grammar-row-gap)' }}>
        <span style={swatch(role)} />
        <span style={{ display: 'flex', flexDirection: 'column', gap: 'var(--grammar-identity-gap)', minWidth: 0 }}>
          <code>--grammar-radius-{role}</code>
          <G.Text tone="muted">{value}: {parts}</G.Text>
        </span>
      </div>
    ))}
  </div>
);

const options = [
  { id: 'all', label: 'All' },
  { id: 'running', label: 'Running' },
  { id: 'waiting', label: 'Waiting' },
];

/** The real parts, one row per role. */
const Parts = () => (
  <Matrix>
    <State label="round: Avatar, IconTile, IconButton">
      <G.Avatar name="Alex Morgan" size="md" />
      <G.IconTile step={1} progress="done" ariaLabel="Step 1: done" />
      <G.IconButton variant="border" source={EllipsisGlyph} label="More" />
    </State>
    <State label="pill: Button">
      <G.Button variant="primary">Deploy</G.Button>
      <G.Button variant="border">Cancel</G.Button>
    </State>
    <State label="surface: a search and a filter Select share one corner">
      <G.SearchField label="Search" isLabelHidden placeholder="Search" clearLabel="Clear search" />
      <G.Select label="Status" isLabelHidden options={options} defaultValue="all" />
      <G.Input id="radius-story-name" name="name" label="Name" isLabelHidden placeholder="Name" />
    </State>
    <State label="chip: Badge, Kbd">
      <G.Badge tone="accent">New</G.Badge>
      <G.Kbd keys={['Ctrl', 'K']} />
    </State>
  </Matrix>
);

/** Story chrome: the nesting law drawn by hand, a surface panel with 4 padding holding item options. */
const Nesting = () => (
  <div data-story-radius-nesting="true" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--grammar-identity-gap)', inlineSize: '14rem', padding: 'var(--grammar-identity-gap)', border: '1px solid var(--border)', borderRadius: 'var(--grammar-radius-surface)', background: 'var(--surface)', boxShadow: 'var(--grammar-shadow-popover)' }}>
    {options.map((option, index) => (
      <span key={option.id} style={{ display: 'flex', alignItems: 'center', minBlockSize: '2.25rem', paddingInline: 'var(--grammar-inline-gap)', borderRadius: 'var(--grammar-radius-item)', background: index === 0 ? 'var(--surface-secondary)' : 'transparent' }}>
        {option.label}
      </span>
    ))}
  </div>
);

const Section = ({ title, children }: { readonly title: string; readonly children: ReactNode }) => (
  <section style={{ display: 'flex', flexDirection: 'column', gap: 'var(--grammar-row-gap)' }}>
    <G.Text>{title}</G.Text>
    {children}
  </section>
);

/** The six roles, the real parts at each, and the nesting example (12 panel, 4 padding, 8 options). */
export const SixRoles: Story = {
  parameters: { grammar: { catalog: true } },
  render: () => (
    <Matrix>
      <Section title="The six roles at --radius 8px">
        <Roles />
      </Section>
      <Section title="The parts">
        <Parts />
      </Section>
      <Section title="Nesting: inner = outer less the padding (a 12 panel with 4 padding holds 8 options)">
        <Nesting />
      </Section>
    </Matrix>
  ),
};

/** One knob: the same roles and parts under a Grammar root whose `--radius` is 4px (surface 6, item 4, overlay 8; round, pill and chip unchanged). */
export const OneKnob: Story = {
  render: (_, { globals }) => (
    <div style={{ '--radius': '0.25rem' } as CSSProperties}>
      <G.GrammarRoot {...familyScope(globals)}>
        <Matrix>
          <Roles />
          <Parts />
          <Nesting />
        </Matrix>
      </G.GrammarRoot>
    </div>
  ),
};
