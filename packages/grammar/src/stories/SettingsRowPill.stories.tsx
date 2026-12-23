import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { Page, Section, Tabs, type PrimaryTabItem, type PrimaryTabItems } from '../common/index.js';

/**
 * A VALUE OF TWO TO FOUR SHORT NAMES IN A SETTINGS ROW, as a pill. It stands at the row's end while the words keep a readable width beside it (10rem);
 * with less room it goes under them and its names share the row's width, on any screen.
 */
const meta: Meta = { title: 'Controls/Settings row pill (0.64.126)', parameters: { layout: 'fullscreen' } };
export default meta;
type Story = StoryObj;

/** Two to four names, as many as a pill takes. */
type Names = readonly [string, string, string?, string?];
type Row = readonly [id: string, title: string, description: string, names: Names];

const item = (name: string): PrimaryTabItem => ({ id: name, label: name });
const itemsOf = ([first, second, third, fourth]: Names): PrimaryTabItems => {
  if (third === undefined) return [item(first), item(second)];
  if (fourth === undefined) return [item(first), item(second), item(third)];
  return [item(first), item(second), item(third), item(fourth)];
};

const Pill = ({ label, names }: { readonly label: string; readonly names: Names }) => {
  const [value, setValue] = useState(names[0]);
  return <Tabs appearance="primary" label={label} selectedKey={value} onSelect={setValue} items={itemsOf(names)} />;
};

const Rows = ({ title, rows }: { readonly title: string; readonly rows: readonly Row[] }) => (
  <Page measure="reading" header={{ title }}>
    <Section
      kind="list"
      layout="settings"
      ariaLabel={title}
      empty={null}
      items={rows.map(([id, name, description, names]) => ({ id, title: name, description, control: <Pill label={name} names={names} /> }))}
    />
  </Page>
);

export const Vietnamese: Story = {
  render: () => (
    <Rows
      title="Cài đặt"
      rows={[
        ['reply', 'Trả lời ngoài giờ', 'Khi khách nhắn lúc đóng cửa', ['Tự động', 'Hỏi trước']],
        ['theme', 'Màu của màn hình', 'Đổi ngay khi bấm', ['Sáng', 'Tối', 'Theo máy']],
        ['report', 'Báo cáo', 'Gửi vào hộp thư của chủ tiệm', ['Mỗi ngày', 'Mỗi tuần', 'Mỗi tháng', 'Không gửi']],
      ]}
    />
  ),
};

export const English: Story = {
  render: () => (
    <Rows
      title="Settings"
      rows={[
        ['reply', 'Replies after hours', 'When a customer writes while you are closed', ['Automatic', 'Ask me']],
        ['theme', 'Appearance', 'Changes at once', ['Light', 'Dark', 'As device']],
        ['report', 'Report', 'Sent to the owner of the shop', ['Every day', 'Weekly', 'Monthly', 'Never']],
      ]}
    />
  ),
};
