import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';
import { Matrix, State } from './fixtures.js';

/**
 * Brand (0.64.56): one accent pick in, every accent token out. `BrandTheme scope="subtree"` brands only its children, so each story
 * cell below is its own tenant; an app mounts `BrandTheme` once around its console with `scope="document"`. Any colour is allowed: the
 * very light and the very dark picks show how the derivation keeps the button text, the tab underline, the focus ring and the
 * soft pair readable in both modes.
 */
const meta: Meta = {
  title: 'Brand/Brand theme (0.64.56)',
};
export default meta;

type Story = StoryObj;

/** Eight curated picks an app might offer as presets, plus the two edge picks. */
const PICKS: ReadonlyArray<{ readonly value: string; readonly label: string }> = [
  { value: '#E11D74', label: 'Rose' },
  { value: '#7547FF', label: 'Purple' },
  { value: '#2563EB', label: 'Blue' },
  { value: '#0F766E', label: 'Teal' },
  { value: '#15803D', label: 'Green' },
  { value: '#E8603C', label: 'Coral' },
  { value: '#DC2626', label: 'Red' },
  { value: '#3F3F46', label: 'Graphite' },
];
const EDGE_PICKS: ReadonlyArray<{ readonly value: string; readonly label: string }> = [
  { value: '#FFF3B0', label: 'Very light (butter)' },
  { value: '#111111', label: 'Very dark (near black)' },
];

const tabs: ReadonlyArray<G.TabItem> = [
  { id: 'overview', label: 'Overview' },
  { id: 'orders', label: 'Orders', count: 3 },
  { id: 'brand', label: 'Brand' },
];

/** What a console paints with the accent: a primary button, the current tab, an accent chip, a selected switch. */
const Sample = ({ name }: { readonly name: string }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--grammar-row-gap)', padding: 'var(--grammar-inset)', background: 'var(--surface)', color: 'var(--foreground)', borderRadius: 'var(--grammar-radius-surface)', border: 'var(--grammar-hairline) solid var(--border)' }}>
    <G.Tabs label={`${name} views`} kind="views" inset="none" selectedKey="orders" onSelect={() => undefined} items={tabs} />
    <div style={{ display: 'flex', gap: 'var(--grammar-inline-gap)', alignItems: 'center', flexWrap: 'wrap' }}>
      <G.Button variant="primary">Save brand</G.Button>
      <G.Button variant="border">Cancel</G.Button>
      <G.Badge tone="accent">{name}</G.Badge>
    </div>
    <G.Switch label="Notify the team" isLabelHidden defaultSelected kind="compact" />
  </div>
);

/** One pick, light and dark side by side, with its derived button contrast. */
const PickRow = ({ value, label }: { readonly value: string; readonly label: string }) => {
  const contrast = G.accentContrastOf(value);
  return (
    <State label={`${label} ${value}: ${contrast.foreground} text ${contrast.ratio.toFixed(1)}:1`}>
      <G.BrandTheme accent={value} scope="subtree" mode="light"><Sample name={label} /></G.BrandTheme>
      <G.BrandTheme accent={value} scope="subtree" mode="dark"><Sample name={label} /></G.BrandTheme>
    </State>
  );
};

/** The curated picks, each light then dark. */
export const CuratedPicks: Story = {
  render: () => <Matrix>{PICKS.map((pick) => <PickRow key={pick.value} {...pick} />)}</Matrix>,
};

/** Any colour is allowed: the very light pick gets ink text and a darkened line; the very dark pick is lightened on the dark ground. */
export const EdgePicks: Story = {
  render: () => <Matrix>{EDGE_PICKS.map((pick) => <PickRow key={pick.value} {...pick} />)}</Matrix>,
};

/** No pick (`null`): the app's own accent stays; nothing is written. */
export const NoPick: Story = {
  render: () => (
    <Matrix>
      <State label="accent null">
        <G.BrandTheme accent={null} scope="subtree"><Sample name="Default" /></G.BrandTheme>
      </State>
    </Matrix>
  ),
};

/** The colour input: a 40 field, swatch plus hex; the swatch opens HeroUI's area, hue slider and the presets. */
export const ColorPickerField: Story = {
  render: () => {
    const [value, setValue] = useState('#E11D74');
    return (
      <Matrix maxWidth={420}>
        <State label="Live: the preview follows the pick" direction="column">
          <G.ColorPicker label="Main colour" value={value} onValueChange={setValue} presets={[...PICKS, ...EDGE_PICKS]} openLabel="Pick a colour" description="Any colour; the text on it is chosen to read." />
          <G.BrandTheme accent={value} scope="subtree"><Sample name="Preview" /></G.BrandTheme>
        </State>
        <State label="Uncontrolled, no presets" direction="column">
          <G.ColorPicker label="Accent" defaultValue="#0F766E" />
        </State>
        <State label="Invalid" direction="column">
          <G.ColorPicker label="Accent" defaultValue="#7547FF" errorMessage="Pick a colour to save." />
        </State>
        <State label="Disabled" direction="column">
          <G.ColorPicker label="Accent" defaultValue="#3F3F46" isDisabled />
        </State>
        <State label="Loading" direction="column">
          <G.ColorPicker label="Accent" defaultValue="#3F3F46" isLoading />
        </State>
      </Matrix>
    );
  },
};

/**
 * A12 typed brand surface options: apps configure the 7 surface/ring hooks through closed typed props on `BrandTheme`
 * without writing raw `--starci-core-*` CSS variables, with or without an accent override.
 */
export const TypedBrandSurfaceOptions: Story = {
  render: () => (
    <Matrix>
      <State label="Typed surface options with brand accent (#D13B3B), light and dark">
        <G.BrandTheme
          accent="#D13B3B"
          scope="subtree"
          mode="light"
          sectionDividers="hairline"
          scheduleToday="surface"
          fieldRingTone="accent-halo"
          fieldRingWeight="wide"
          controlPlate="surface"
          quoteSurface="transparent"
          quoteEdge="rule"
        >
          <G.Stack gap="row">
            <G.Quote source="Operations Handbook">Every approval leaves a signed audit trail before dispatch.</G.Quote>
            <G.Input id="brand-workspace-light" name="workspace" label="Workspace name" defaultValue="Nivo Retail" />
            <G.Meter label="Monthly credit usage" value={68} valueLabel="68 of 100 credits" />
            <G.Alert tone="informative" title="Sync schedule" description="Meaning notices stay info blue regardless of brand accent." />
          </G.Stack>
        </G.BrandTheme>
        <G.BrandTheme
          accent="#D13B3B"
          scope="subtree"
          mode="dark"
          sectionDividers="hairline"
          scheduleToday="surface"
          fieldRingTone="accent-halo"
          fieldRingWeight="wide"
          controlPlate="surface"
          quoteSurface="transparent"
          quoteEdge="rule"
        >
          <G.Stack gap="row">
            <G.Quote source="Operations Handbook">Every approval leaves a signed audit trail before dispatch.</G.Quote>
            <G.Input id="brand-workspace-dark" name="workspace" label="Workspace name" defaultValue="Nivo Retail" />
            <G.Meter label="Monthly credit usage" value={68} valueLabel="68 of 100 credits" />
            <G.Alert tone="informative" title="Sync schedule" description="Meaning notices stay info blue regardless of brand accent." />
          </G.Stack>
        </G.BrandTheme>
      </State>
      <State label="Typed surface options without overriding accent (accent omitted)">
        <G.BrandTheme
          scope="subtree"
          sectionDividers="hairline"
          quoteSurface="transparent"
          quoteEdge="rule"
        >
          <G.Quote source="Policy">Default brand accent stays untouched when accent is omitted.</G.Quote>
        </G.BrandTheme>
      </State>
    </Matrix>
  ),
};

/**
 * A12 ToneSlot token-only contract and custom-tone WCAG AA (4.5:1) contrast verification:
 * `checkToneContrast` passes accessible pairs and flags low-contrast pairs; `isTokenVarRef` accepts only `var(--token)`.
 */
export const ToneContrastAndTokenOnlySlot: Story = {
  render: () => {
    const passing = G.checkToneContrast('#EFF6FF', '#1E40AF');
    const failing = G.checkToneContrast('#EFF6FF', '#93C5FD');
    const validSlot: G.ToneSlot = { soft: 'var(--info-soft)', ink: 'var(--info-soft-foreground)' };
    return (
      <Matrix>
        <State label="Custom tone WCAG AA contrast check (minimum 4.5:1)" direction="column">
          <G.Text>{`Accessible pair (#1E40AF on #EFF6FF): ${passing ? `${passing.ratio.toFixed(1)}:1 (${passing.passes ? 'PASS' : 'FAIL'})` : 'unresolved'}`}</G.Text>
          <G.Text>{`Low-contrast pair (#93C5FD on #EFF6FF): ${failing ? `${failing.ratio.toFixed(1)}:1 (${failing.passes ? 'PASS' : 'FAIL'})` : 'unresolved'}`}</G.Text>
          <G.Text>{`TokenVarRef check (var(--info-soft)): ${String(G.isTokenVarRef(validSlot.soft))}; raw hex (#EFF6FF): ${String(G.isTokenVarRef('#EFF6FF'))}`}</G.Text>
        </State>
        <State label="Principle 6 & Decision 9: Meter uses brand accent; notices use meaning tones" direction="column">
          <G.BrandTheme accent="#0F766E" scope="subtree">
            <G.Stack gap="row">
              <G.Meter label="Storage quota (brand measure fill)" value={74} valueLabel="7.4 of 10 GB" />
              <G.Alert tone="informative" title="Information notice" description="Uses info meaning tone, never brand teal." />
              <G.Alert tone="affirmative" title="Connected" description="Uses success meaning tone across every brand." />
            </G.Stack>
          </G.BrandTheme>
        </State>
      </Matrix>
    );
  },
};
