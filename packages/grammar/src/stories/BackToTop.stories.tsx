import type { Meta, StoryObj } from '@storybook/react';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/BackToTop' };
export default meta;

type Story = StoryObj;

const VIEWPORTS = {
  phone360: { name: 'Phone 360 x 740', styles: { width: '360px', height: '740px' }, type: 'mobile' },
  phone375: { name: 'Phone 375 x 812', styles: { width: '375px', height: '812px' }, type: 'mobile' },
  phone390: { name: 'Phone 390 x 844', styles: { width: '390px', height: '844px' }, type: 'mobile' },
} as const;

const at = (value: keyof typeof VIEWPORTS) => ({
  parameters: { viewport: { options: VIEWPORTS }, grammar: { bleed: true } },
  globals: { viewport: { value, isRotated: false } },
});

/* ---------------------------------------------------------------- 2. BackToTop is the one control size */

/** A long page with the button shown at once (`threshold={-1}`: shown from the top, for the shot); its ring fills as the page scrolls. */
export const BackToTop375: Story = {
  name: 'BackToTop: the round button is the one control size (375)',
  ...at('phone375'),
  render: () => (
    <div style={{ padding: 16 }}>
      <G.Stack gap="section">
        {Array.from({ length: 12 }, (_, index) => (
          <G.Text key={index}>Đoạn {index + 1}: một trang dài để nút lên đầu trang có chỗ cuộn, vòng quanh nút đầy dần theo phần đã đọc.</G.Text>
        ))}
      </G.Stack>
      <G.BackToTop label="Lên đầu trang" threshold={-1} />
    </div>
  ),
};
