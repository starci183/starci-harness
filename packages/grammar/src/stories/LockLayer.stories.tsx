import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { BookGlyph } from './fixtures.js';

/**
 * Lock layer verification (Wave 3 — A16-01 / Decision 7):
 * 1. All 10 Wave 0 sampled components × 7 look properties resist `@layer utilities { ... !important }` overrides (70/70 -> 0/70).
 * 2. `starci-grammar-lock-offset-pop` / `starci-grammar-lock-core` beats `starci-grammar-lock` (Offset Pop `Button` keeps `--offset-pop-control-radius`, Core keeps pill).
 * 3. Host geometry (`width`, `margin`, `flex`) stays unlocked.
 */
const meta: Meta = {
  title: 'Foundations/Lock layer',
  parameters: { layout: 'padded', grammar: { catalog: true } },
};
export default meta;
type Story = StoryObj;

const noop = (): void => undefined;

const LOCKED_PROPERTIES = [
  'background-color',
  'color',
  'border-color',
  'border-radius',
  'box-shadow',
  'font-weight',
  'font-size',
] as const;

const SAMPLED_COMPONENTS: readonly { readonly name: string; readonly selector: string }[] = [
  { name: 'Button', selector: 'button.starci-core-button' },
  { name: 'Badge', selector: 'span[data-component="Badge"]' },
  { name: 'IconTile', selector: 'span[data-component="IconTile"]' },
  { name: 'SurfaceCard', selector: 'section[data-component="SurfaceCard"]' },
  { name: 'Tabs', selector: 'div[data-component="Tabs"]' },
  { name: 'Alert', selector: 'div[data-component="Alert"]' },
  { name: 'ListRow', selector: 'li[data-component="ListRow"]' },
  { name: 'Avatar', selector: 'span[data-component="Avatar"]' },
  { name: 'Footer', selector: 'footer[data-component="Footer"]' },
  { name: 'Dialog', selector: 'section[data-component="Dialog"]' },
];

/**
 * Simulates Tailwind v4 `!` utilities (`@layer utilities { ... !important }`) targeting every sampled component root.
 * Because `.storybook/preview.tsx` imports `layers.css` first (`starci-grammar-lock*` before `utilities`),
 * CSS Cascade Level 5 `!important` inversion guarantees 0/70 properties change once lock blocks land in A16-01B / A17.
 */
const TAILWIND_IMPORTANT_ATTACK_CSS = `
@layer utilities {
  [data-lock-probe="attack"] :is(
    button.starci-core-button,
    span[data-component="Badge"],
    span[data-component="IconTile"],
    section[data-component="SurfaceCard"],
    div[data-component="Tabs"],
    div[data-component="Alert"],
    li[data-component="ListRow"],
    span[data-component="Avatar"],
    footer[data-component="Footer"],
    section[data-component="Dialog"]
  ) {
    background-color: rgb(239, 68, 68) !important;
    color: rgb(253, 224, 71) !important;
    border-color: rgb(34, 197, 94) !important;
    border-radius: 0px !important;
    box-shadow: rgb(255, 0, 255) 0px 0px 0px 9px !important;
    font-weight: 100 !important;
    font-size: 31px !important;
    transition: none !important;
  }
}
`;

const SampleGrid = ({ probe }: { readonly probe: 'baseline' | 'attack' }) => (
  <div data-lock-probe={probe}>
    <G.Stack gap="row">
      <G.Cluster gap="inline">
        <G.Button variant="primary" onPress={noop}>Save changes</G.Button>
        <G.Badge tone="success">Connected</G.Badge>
        <G.IconTile source={BookGlyph} tone="accent" ariaLabel="Guide" />
        <G.Avatar name="Minh Nguyen" seed="minh-nguyen" size="sm" />
      </G.Cluster>

      <G.SurfaceCard label="Workspace summary" fact="3 active">
        <G.Text>All services are operating normally.</G.Text>
      </G.SurfaceCard>

      <G.Tabs
        kind="filter"
        label="Plan filter"
        selectedKey="all"
        onSelect={noop}
        items={[
          { id: 'all', label: 'All', count: 4 },
          { id: 'team', label: 'Team', count: 2 },
        ]}
      />

      <G.Alert
        tone="informative"
        title="Scheduled maintenance"
        description="Deployments pause for 5 minutes at midnight."
      />

      <G.Section
        kind="list"
        title="Recent orders"
        empty={<G.EmptyNotice message="No orders yet." />}
        items={[
          { id: 'ord-1', title: 'Order #1042', description: 'Paid via bank transfer' },
        ]}
      />

      <G.Footer
        label="Footer"
        brand={<G.Text role="label.item">NIVO</G.Text>}
        groups={[
          {
            id: 'product',
            label: 'Product',
            links: [{ id: 'pricing', label: 'Pricing', href: '#pricing' }],
          },
        ]}
        legal={<G.Text role="caption" tone="muted">2026 NIVO</G.Text>}
      />

      <G.Dialog
        presentation="inline"
        size="sm"
        title="Confirm export"
        description="Export 120 rows to CSV."
        closeLabel="Close dialog"
        footer={<G.Button variant="primary" onPress={noop}>Export</G.Button>}
      >
        <G.Text>Ready to download.</G.Text>
      </G.Dialog>
    </G.Stack>
  </div>
);

/**
 * 1. All 10 Wave 0 components × 7 look properties resist `@layer utilities { ... !important }`.
 * Asserts 0/70 overrides (down from Wave 0's 70/70).
 */
export const ResistTailwindImportantUtilities: Story = {
  render: () => (
    <>
      <style>{TAILWIND_IMPORTANT_ATTACK_CSS}</style>
      <G.Stack gap="section">
        <SampleGrid probe="baseline" />
        <SampleGrid probe="attack" />
      </G.Stack>
    </>
  ),
  play: async ({ canvasElement }) => {
    const baselineRoot = canvasElement.querySelector('[data-lock-probe="baseline"]');
    const attackRoot = canvasElement.querySelector('[data-lock-probe="attack"]');
    expect(baselineRoot).not.toBeNull();
    expect(attackRoot).not.toBeNull();
    if (baselineRoot === null || attackRoot === null) return;

    const leaks: string[] = [];
    for (const { name, selector } of SAMPLED_COMPONENTS) {
      const baseEl = baselineRoot.querySelector(selector);
      const attackEl = attackRoot.querySelector(selector);
      expect(baseEl, `${name} baseline element missing`).not.toBeNull();
      expect(attackEl, `${name} attack element missing`).not.toBeNull();
      if (baseEl === null || attackEl === null) continue;

      const baseStyle = getComputedStyle(baseEl);
      const attackStyle = getComputedStyle(attackEl);
      for (const prop of LOCKED_PROPERTIES) {
        const expected = baseStyle.getPropertyValue(prop);
        const actual = attackStyle.getPropertyValue(prop);
        if (actual !== expected) {
          leaks.push(`${name}.${prop}: expected "${expected}", got "${actual}"`);
        }
      }
    }
    expect(leaks, `Locked properties leaked to @layer utilities !important:\n${leaks.join('\n')}`).toEqual([]);
  },
};

/**
 * 2. Family lock layers (`starci-grammar-lock-offset-pop`, `starci-grammar-lock-core`) beat `starci-grammar-lock` and `@layer utilities !important`.
 */
export const FamilyLockBeatsCommonLock: Story = {
  render: () => (
    <>
      <style>{TAILWIND_IMPORTANT_ATTACK_CSS}</style>
      <div data-lock-probe="attack">
        <G.Button variant="primary" onPress={noop}>Continue</G.Button>
      </div>
    </>
  ),
  play: async ({ canvasElement }) => {
    // The canvas holds the family's root, not the other way round.
    const root = canvasElement.querySelector('[data-grammar-family]');
    const family = root?.getAttribute('data-grammar-family') ?? 'core';
    const button = canvasElement.querySelector('button.starci-core-button');
    expect(button).not.toBeNull();
    if (button === null) return;

    const radius = getComputedStyle(button).borderRadius;
    expect(radius).not.toBe('0px');
    if (family === 'offset-pop') {
      const rootRadius = getComputedStyle(root ?? button).getPropertyValue('--offset-pop-control-radius').trim();
      expect(radius).not.toBe('999px');
      expect(Number.parseFloat(radius)).toBeGreaterThan(0);
      if (rootRadius.endsWith('rem')) {
        const expectedPx = `${String(Number.parseFloat(rootRadius) * 16)}px`;
        expect(radius).toBe(expectedPx);
      }
    } else if (family === 'core') {
      expect(radius).toBe('999px');
    }
  },
};

const GEOMETRY_HOST_CSS = `
@layer utilities {
  .lock-geometry-row {
    display: flex;
    gap: 16px;
  }
  .lock-geometry-fixed {
    width: 240px;
    margin-top: 24px;
    flex: 0 0 240px;
  }
  .lock-geometry-grow {
    margin-top: 12px;
    flex: 1 1 0%;
  }
}
`;

/**
 * 3. Host geometry (`width`, `margin`, `flex`) stays unlocked and is never overridden by `starci-grammar-lock`.
 */
export const HostGeometryUnlocked: Story = {
  render: () => (
    <>
      <style>{GEOMETRY_HOST_CSS}</style>
      <div className="lock-geometry-row">
        <div className="lock-geometry-fixed" data-geometry-probe="fixed">
          <G.SurfaceCard label="Fixed rail">
            <G.Text>240px host column with 24px top margin.</G.Text>
          </G.SurfaceCard>
        </div>
        <div className="lock-geometry-grow" data-geometry-probe="grow">
          <G.SurfaceCard label="Flexible main">
            <G.Text>Flex-grow host column with 12px top margin.</G.Text>
          </G.SurfaceCard>
        </div>
      </div>
    </>
  ),
  play: async ({ canvasElement }) => {
    const fixed = canvasElement.querySelector('[data-geometry-probe="fixed"]');
    const grow = canvasElement.querySelector('[data-geometry-probe="grow"]');
    expect(fixed).not.toBeNull();
    expect(grow).not.toBeNull();
    if (fixed === null || grow === null) return;

    const fixedStyle = getComputedStyle(fixed);
    const growStyle = getComputedStyle(grow);
    expect(fixedStyle.width).toBe('240px');
    expect(fixedStyle.marginTop).toBe('24px');
    expect(fixedStyle.flexGrow).toBe('0');
    expect(growStyle.marginTop).toBe('12px');
    expect(growStyle.flexGrow).toBe('1');
  },
};
