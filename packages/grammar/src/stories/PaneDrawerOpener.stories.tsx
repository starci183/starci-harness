import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { MenuGlyph } from './fixtures.js';

/**
 * PaneDrawerOpener: icon button that opens a collapsed drawer pane of the same PaneGrid when rendered outside PaneHeader.
 * Covers Core & Offset Pop, light & dark via Storybook globals.
 */
const meta: Meta = { title: 'Shell/PaneDrawerOpener', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

/** Opener rendered inside a PaneGrid with a drawer-collapsing aside pane at narrow width. */
export const InsidePaneGrid: Story = {
  render: () => (
    <div style={{ maxWidth: 420, height: 360, display: 'flex' }}>
      <G.PaneGrid label="Workspace with collapsible rail" areas={['main aside']} columns={['fill', 'standard']}>
        <G.Pane area="main" scroll label="Inbox">
          <G.PaneSection>
            <G.Stack gap="row">
              <G.Cluster gap="inline" align="center">
                <G.PaneDrawerOpener pane="aside" icon={MenuGlyph} label="Mở bảng bộ lọc" />
                <G.Heading level={2}>Hộp thư khách hàng</G.Heading>
              </G.Cluster>
              <G.Text tone="muted">
                Khi khung hẹp hơn điểm gãy wide, PaneDrawerOpener hiện nút mở ngăn bộ lọc ngay trong vùng chính.
              </G.Text>
            </G.Stack>
          </G.PaneSection>
        </G.Pane>
        <G.Pane
          area="aside"
          content="full"
          scroll
          label="Filters"
          collapse="drawer"
          trigger="head"
          collapseLabel="Bộ lọc cuộc hội thoại"
          closeLabel="Đóng bộ lọc"
        >
          <G.PaneSection>
            <G.Stack gap="inline">
              <G.Text isStrong>Bộ lọc</G.Text>
              <G.Text tone="muted">Chờ phản hồi · Đã gán nhân viên</G.Text>
            </G.Stack>
          </G.PaneSection>
        </G.Pane>
      </G.PaneGrid>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const opener = canvasElement.querySelector<HTMLElement>('[data-component="PaneDrawerOpener"]');
    expect(opener).not.toBeNull();
    expect(opener?.getAttribute('data-grammar-pane-opener')).toBe('aside');
  },
};
