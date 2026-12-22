import type { Meta, StoryObj } from '@storybook/react-vite';
import { BrokenPage, DetailPage, EmptyPage, FinishPage, FormPage, ListPage, SettingsPage } from './pages/offset-pop/index.js';

/** The whole pages of Offset Pop, one file each in src/stories/pages/offset-pop; contexts/grammars/layout/offset-pop.md prints them. */
const meta: Meta = { title: 'Page examples/Offset Pop', globals: { grammarFamily: 'offset-pop' }, parameters: { grammar: { bleed: true } } };
export default meta;
type Story = StoryObj;

export const List: Story = { render: () => <ListPage /> };
export const Detail: Story = { render: () => <DetailPage /> };
export const Settings: Story = { render: () => <SettingsPage /> };
export const SomethingBroken: Story = { render: () => <BrokenPage /> };
export const FormOneAtATime: Story = { render: () => <FormPage /> };
export const NothingYet: Story = { render: () => <EmptyPage /> };
export const LessonFinished: Story = { render: () => <FinishPage /> };
