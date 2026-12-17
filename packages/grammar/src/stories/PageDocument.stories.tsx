import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

/**
 * `Page chrome="document"`: a long scrolling document (a public site page, a landing). The body is as tall as its content, never clips, has no gutter
 * and no block padding, so the document scrolls and its sections own their own measure. With no `header` the page draws no box at all: its
 * children are laid out as direct children of the region, as with no Page. Under the trail alone or a band the body follows one region step down.
 * Use `bleed` for a full-height app surface and `standard` for a padded report.
 */
const meta: Meta = {
  title: 'Compositions/Page document',
  parameters: { grammar: { bleed: true } },
};
export default meta;
type Story = StoryObj;

const sections = Array.from({ length: 12 }, (_, index) => index + 1);

const Sections = () => (
  <>
    {sections.map((index) => (
      <G.Section key={index} title={`Section ${index}`}>
        <G.Text>Each section of a document keeps its own measure; the page adds no gutter, no clip and no height.</G.Text>
      </G.Section>
    ))}
  </>
);

/** No header: the page is `display: contents`, so the twelve sections lay out as if they stood in the region with no Page. The document scrolls, nothing is clipped. */
export const NoHeader: Story = {
  render: () => (
    <G.Page chrome="document">
      <Sections />
    </G.Page>
  ),
};

/** The trail alone: the breadcrumbs stick at the top while the document scrolls, the body starts a region step under them. */
export const WithTrail: Story = {
  render: () => (
    <G.Page chrome="document" header={{ breadcrumbs: { label: 'Breadcrumb', items: [{ id: 'site', label: 'Site', href: '#site' }, { id: 'pricing', label: 'Pricing' }] } }}>
      <Sections />
    </G.Page>
  ),
};

/** A band (the heading and its separator) over a long body: the band is sticky, the body is as tall as its sections. */
export const WithBand: Story = {
  render: () => (
    <G.Page chrome="document" header={{ title: 'Pricing' }}>
      <Sections />
    </G.Page>
  ),
};
