import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

/** ARTICLE-HEADINGS-14 (0.37.14): h2 to h4 of a console Markdown note are 14 (type law 14/12), ranked by weight and tone; the heading elements stay. */
const meta: Meta = { title: 'Surfaces/Markdown headings' };
export default meta;
type Story = StoryObj;

const headingsSource = `## The résumé of HTTP

A request travels from the browser to the server and back, naïve and façade-free.

### Methods

GET reads, POST writes.

#### Status codes

200 means success.`;

export const ArticleHeadings: Story = {
  render: () => (
    <div style={{ inlineSize: 420 }}>
      <G.Markdown source={headingsSource} />
    </div>
  ),
};
