import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { Matrix, State } from './fixtures.js';

const meta: Meta = { title: 'Surfaces/Section band ink' };
export default meta;
type Story = StoryObj;

/** A drawn colour as its relative luminance, read back from a canvas so that oklch and color-mix read too. */
const luminance = (color: string): number => {
  const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
  if (pen === null) throw new Error('no canvas');
  pen.fillStyle = color;
  pen.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = [...pen.getImageData(0, 0, 1, 1).data].map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (ink: string, ground: string): number => {
  const [low = 0, high = 0] = [luminance(ink), luminance(ground)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
};
const STATUS_TONES = ['success', 'info', 'warning', 'danger'] as const;

/** A callout or brand band hands its own ink to the copy inside it: no tone prop, the band is the fact; a card on the band draws its own ink again. */
export const BandInk: Story = {
  render: () => (
    <Matrix maxWidth={1080}>
      <State label="Callout and brand bands: heading, body, muted caption and the section head take the band's ink; a card on the band keeps its own" direction="column">
        <G.Page chrome="document">
          <G.Section sectionRole="content" id="band-ink-content" title="Why the owner keeps the last word" caption="A content band keeps the page's own ink.">
            <G.Stack gap="row">
              <G.Text>Every reply that leaves the workspace waits for the owner's approval until the rule is switched on.</G.Text>
              <G.Text role="caption">Approval rules can be changed at any time in the settings of each workflow.</G.Text>
            </G.Stack>
          </G.Section>
          <G.Section sectionRole="callout" id="band-ink-callout" eyebrow="Brand promise" title="Big ambition becomes the capability of the whole company" caption="Written for every person who joins, not only for the founders.">
            <G.Stack gap="row">
              <G.Heading level={3}>Ambition first, tools second</G.Heading>
              <G.Text>Why NIVO was born, where it is going, and how the brand shows that intent in every screen.</G.Text>
              <G.Text>A small team with clear rules can run the work of a company ten times its size, because every step has an owner.</G.Text>
              <G.Text role="caption">Updated with the brand guide of December 2026.</G.Text>
              <G.Text tone="success">Approved by the brand council</G.Text>
              {STATUS_TONES.slice(1).map((tone) => <G.Text key={tone} tone={tone}>{`A line with the ${tone} tone`}</G.Text>)}
              <G.Grid kind="cards" columns={2}>
                <G.SurfaceCard kind="body" label="On a card">
                  <G.Text>A card on the band paints its own ground, so its copy keeps the card's ink.</G.Text>
                </G.SurfaceCard>
                <G.SurfaceCard kind="body" label="Muted on a card">
                  <G.Text role="caption">The card's caption stays the card's muted tone.</G.Text>
                </G.SurfaceCard>
              </G.Grid>
            </G.Stack>
          </G.Section>
          <G.Section sectionRole="brand" id="band-ink-brand" ariaLabel="Get started">
            <G.Stack gap="row">
              <G.Heading level={2}>Start with one real workflow today</G.Heading>
              <G.Text>Connect your inbox and review the first ten runs before enabling automatic replies.</G.Text>
              <G.Text role="caption">No card needed for the first fourteen days.</G.Text>
              {STATUS_TONES.map((tone) => <G.Text key={tone} tone={tone}>{`A line with the ${tone} tone`}</G.Text>)}
              <G.Cluster gap="inline">
                <G.Button variant="primary">Create workspace</G.Button>
                <G.Button variant="border">Talk to sales</G.Button>
              </G.Cluster>
            </G.Stack>
          </G.Section>
        </G.Page>
      </State>
    </Matrix>
  ),
  play: async ({ canvasElement }) => {
    const bands = canvasElement.querySelectorAll<HTMLElement>('[data-grammar-section-role="callout"], [data-grammar-section-role="brand"]');
    await expect(bands).toHaveLength(2);
    for (const band of bands) {
      const ground = getComputedStyle(band).backgroundColor;
      const lines = STATUS_TONES.flatMap((tone) => [...band.querySelectorAll(`[data-component="Text"][data-grammar-on-band][data-tone="${tone}"]`)]);
      await expect(lines).toHaveLength(4);
      for (const line of lines) await expect(contrast(getComputedStyle(line).color, ground)).toBeGreaterThanOrEqual(4.5);
    }
  },
};
