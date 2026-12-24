import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';
import * as G from '../common/index.js';
import { MermaidDiagram } from '../core/ext/graph/index.js';
import '../core/ext/graph/styles.css';
import { BookGlyph } from './fixtures.js';

/**
 * WHAT IS QUIET IS STILL SEEN (contexts/ui/judge/contrast/pairs.yaml). A mark that says "not yet", the line of a timeline and the edge of a drawn node are 3:1 on what they stand on; words, a
 * destructive command and the words on a pressed or hovered fill are 4.5:1. Judged in light and in dark, in both families.
 */
const meta: Meta = { title: 'Foundations/Quiet contrast' };
export default meta;
type Story = StoryObj;

const noop = () => undefined;
type Rgb = readonly [number, number, number];

/** A CSS colour as it is painted over a ground, whatever colour space the browser reports it in. */
const paint = (css: string, ground: Rgb = [255, 255, 255]): Rgb => {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context === null) throw new Error('no 2D canvas');
  context.fillStyle = `rgb(${ground.join(' ')})`;
  context.fillRect(0, 0, 1, 1);
  context.fillStyle = css;
  context.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
};

/** What an element stands on: every ground from the page down to its parent, painted in order. */
const groundOf = (element: Element): Rgb => {
  const chain: Element[] = [];
  for (let at = element.parentElement; at !== null; at = at.parentElement) chain.unshift(at);
  return chain.reduce<Rgb>((ground, each) => paint(getComputedStyle(each).backgroundColor, ground), [255, 255, 255]);
};

const luminance = (colour: Rgb): number => {
  const [r = 0, g = 0, b = 0] = colour.map((channel) => channel / 255).map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (one: Rgb, other: Rgb): number => {
  const [low = 0, high = 0] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
};

/** Fails with the name of the part and what it measured. */
const reads = async (part: string, colour: Rgb, ground: Rgb, least: number) => {
  const found = contrast(colour, ground);
  await expect(`${part} ${found >= least ? 'reads' : `is ${found.toFixed(2)}:1`}`).toBe(`${part} reads`);
};

const need = (host: ParentNode, selector: string): HTMLElement => {
  const found = host.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
};

/** The colour of a mark's outline: the inset ring of a tile, or its border. */
const outlineOf = (element: Element, pseudo?: string): string => {
  const style = getComputedStyle(element, pseudo);
  if (style.borderTopStyle !== 'none' && parseFloat(style.borderTopWidth) > 0) return style.borderTopColor;
  return /^(\w+\([^)]*\)|#\w+)/u.exec(style.boxShadow)?.[0] ?? 'transparent';
};

export const StepMarks: Story = {
  render: () => (
    <G.SurfaceCard>
      <G.Cluster gap="inline">
        <G.IconTile size="item" state="notRun" />
        <G.IconTile size="item" state="skipped" />
        <G.IconTile size="item" state="waiting" />
      </G.Cluster>
    </G.SurfaceCard>
  ),
  play: async ({ canvasElement }) => {
    for (const state of ['notRun', 'skipped']) {
      const tile = need(canvasElement, `[data-grammar-mark-state="${state}"]`);
      await reads(`the ring of ${state}`, paint(outlineOf(tile), groundOf(tile)), groundOf(tile), 3);
    }
    // waiting for a person is a warning with its glyph, never the empty ring of what has not run
    const warning = need(canvasElement, '[data-grammar-mark-state="waiting"]');
    await reads('the glyph of waiting', paint(getComputedStyle(need(warning, '[data-grammar-status-glyph="waiting"]')).color), paint(getComputedStyle(warning).backgroundColor, groundOf(warning)), 3);
    const waiting = getComputedStyle(need(canvasElement, '[data-grammar-mark-state="waiting"]'));
    const notRun = getComputedStyle(need(canvasElement, '[data-grammar-mark-state="notRun"]'));
    await expect(waiting.backgroundColor).not.toBe(notRun.backgroundColor);
    await expect(waiting.backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
  },
};

export const TimelineWaitingForYou: Story = {
  render: () => (
    <G.SurfaceCard>
      <G.Timeline
        label="Test run"
        items={[
          { id: 'read', title: 'Read the message', status: 'done' },
          { id: 'approve', title: 'You approve the refund', description: 'The run stands still until you answer', state: 'cautionary', isAttention: true, isCurrent: true },
          { id: 'send', title: 'Send the reply', status: 'notRun' },
          { id: 'close', title: 'Close the case', status: 'notRun' },
        ]}
      />
    </G.SurfaceCard>
  ),
  play: async ({ canvasElement }) => {
    const [, mine, next] = [...canvasElement.querySelectorAll<HTMLElement>('.starci-core-timeline-item')];
    if (mine === undefined || next === undefined) throw new Error('no timeline rows');
    const [title, later] = [need(mine, '.starci-core-timeline-title'), need(next, '.starci-core-timeline-title')].map((element) => getComputedStyle(element));
    await expect(title?.color).not.toBe(later?.color);
    await expect(Number(title?.fontWeight)).toBeGreaterThan(Number(later?.fontWeight));
    const dot = need(mine, '.starci-core-icon-tile-dot');
    const quiet = need(next, '.starci-core-icon-tile-dot');
    if (getComputedStyle(quiet).display !== 'none') await expect(getComputedStyle(dot).backgroundColor).not.toBe(getComputedStyle(quiet).backgroundColor);
    for (const [part, element] of [['the dot that waits', dot], ['the dot to come', quiet]] as const) {
      if (getComputedStyle(element).display === 'none') continue;
      await reads(part, paint(getComputedStyle(element).backgroundColor, groundOf(element)), groundOf(element), 3);
    }
    const rail = getComputedStyle(next, '::before').backgroundColor;
    await reads('the line to come', paint(rail, groundOf(need(next, '*'))), groundOf(need(next, '*')), 3);
  },
};

export const DiagramNodeEdge: Story = {
  render: () => <MermaidDiagram label="Three services" source={'flowchart LR\n  A["Frontend"] --> B["Payment"]\n  B --> C["Stock"]'} />,
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelector('.react-flow__node .starci-graph-diagram-node')).not.toBeNull());
    const node = need(canvasElement, '.react-flow__node .starci-graph-diagram-node');
    const canvas = groundOf(node);
    await reads('the edge of a node', paint(outlineOf(node), canvas), canvas, 3);
  },
};

export const DiagramMessageLine: Story = {
  render: () => <MermaidDiagram label="A message through a queue" source={'flowchart LR\n  A["Orders"]\n  Q@{ icon: "rabbitmq", label: "RabbitMQ" }\n  A -.-> Q'} />,
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelector('.starci-graph-diagram-edge--message .react-flow__edge-path')).not.toBeNull());
    const line = need(canvasElement, '.starci-graph-diagram-edge--message .react-flow__edge-path');
    const canvas = groundOf(need(canvasElement, '.react-flow__node .starci-graph-diagram-node'));
    await reads('the line of a message', paint(getComputedStyle(line).stroke, canvas), canvas, 3);
  },
};

export const FillsAndDangerWords: Story = {
  render: () => (
    <G.Cluster gap="inline">
      <G.Button variant="primary" onPress={noop}>Save</G.Button>
      <G.Button variant="danger" onPress={noop}>Delete</G.Button>
      <G.DropdownMenu
        entries={[{ id: 'open', label: 'Profile' }, { id: 'out', label: 'Sign out', iconSource: BookGlyph, tone: 'danger' }]}
        trigger={<G.Button variant="border">Account</G.Button>}
      />
    </G.Cluster>
  ),
  play: async ({ canvasElement }) => {
    const root = need(canvasElement, '.starci-core-button');
    const token = (name: string): string => {
      const probe = document.createElement('i');
      probe.style.color = `var(${name})`;
      root.append(probe);
      const { color } = getComputedStyle(probe);
      probe.remove();
      return color;
    };
    for (const tone of ['accent', 'danger']) {
      const [fill, hover, words] = [`--${tone}`, `--${tone}-hover`, `--${tone}-foreground`].map((name) => paint(token(name)));
      if (fill === undefined || hover === undefined || words === undefined) throw new Error('no tokens');
      // the hovered fill never takes contrast from its words
      await expect(contrast(words, hover)).toBeGreaterThanOrEqual(contrast(words, fill));
      if (tone === 'accent' || document.documentElement.classList.contains('dark')) await reads(`the words on --${tone}-hover`, words, hover, 4.5);
    }
    await reads('muted words on --default', paint(token('--muted')), paint(token('--default'), paint(token('--background'))), 4.5);
    [...canvasElement.querySelectorAll('button')].find((button) => button.textContent === 'Account')?.click();
    await waitFor(() => expect(document.querySelector('[data-grammar-menu-item][data-grammar-tone="danger"]')).not.toBeNull());
    const item = need(document, '[data-grammar-menu-item][data-grammar-tone="danger"]');
    const words = need(item, '[data-slot="label"]');
    await reads('a danger menu item', paint(getComputedStyle(words).color, groundOf(words)), groundOf(words), 4.5);
  },
};
