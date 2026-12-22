import type { Meta, StoryObj } from '@storybook/react-vite';
import { BrokenPage, DetailPage, EmptyPage, FailedPage, FailedPartPage, FormPage, ListPage, LoadedPage, LoadingPage, SettingsPage } from './pages/core/index.js';

/** The whole pages of Core, one file each in src/stories/pages/core; contexts/grammars/layout/core.md prints them beside the list of their places. */
const meta: Meta = { title: 'Page examples/Core', globals: { grammarFamily: 'core' }, parameters: { grammar: { bleed: true } } };
export default meta;
type Story = StoryObj;

export const List: Story = { render: () => <ListPage /> };
export const Detail: Story = { render: () => <DetailPage /> };
export const Settings: Story = { render: () => <SettingsPage /> };
export const SomethingBroken: Story = { render: () => <BrokenPage /> };
export const FormToFill: Story = { render: () => <FormPage /> };
export const NothingYet: Story = { render: () => <EmptyPage /> };
export const Loading: Story = { render: () => <LoadingPage /> };
export const Loaded: Story = { render: () => <LoadedPage /> };
export const NotRead: Story = { render: () => <FailedPage /> };
export const PartNotRead: Story = { render: () => <FailedPartPage /> };
