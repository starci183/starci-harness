import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/MarkdownTableFrame', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.MarkdownArticle ariaLabel="Pricing comparison">
    <G.MarkdownTableFrame label="So sánh gói dịch vụ">
      <table>
        <thead>
          <tr>
            <th>Plan</th>
            <th>Workspaces</th>
            <th>Monthly price</th>
            <th>Support SLA</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Starter</td>
            <td>1 workspace</td>
            <td>490.000 VND</td>
            <td>Email trong 24h</td>
          </tr>
          <tr>
            <td>Business</td>
            <td>5 workspaces</td>
            <td>1.990.000 VND</td>
            <td>Ưu tiên trong 4h</td>
          </tr>
        </tbody>
      </table>
    </G.MarkdownTableFrame>
  </G.MarkdownArticle>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
