import type { Meta, StoryObj } from '@storybook/react-vite';
import { Section, Select, Stack, Tabs } from '../core/index.js';

const meta: Meta = { title: 'Surfaces/Section filter reading row' };
export default meta;

const PATHS = [{ id: 'all', label: 'Mọi trại' }, { id: 'td', label: 'Trại Tấn Dũng' }];

export const TabsAndCompactSelect: StoryObj = {
  render: () => (
    <Stack gap="section" measure="reading">
      <Section
        kind="list"
        title="Đơn của anh Bảy"
        filter={(
          <>
            <Tabs kind="filter" label="Trạng thái" items={[{ id: 'all', label: 'Tất cả', count: 3 }, { id: 'done', label: 'Đã giao', count: 1 }, { id: 'wait', label: 'Chờ giao', count: 2 }]} selectedKey="all" onSelect={() => undefined} />
            <Select label="Trại" isLabelHidden appearance="compact" options={PATHS} defaultValue="all" />
          </>
        )}
        items={[{ id: 'dh', title: 'Đơn DH0123' }]}
        empty="Chưa có đơn"
      />
    </Stack>
  ),
};
