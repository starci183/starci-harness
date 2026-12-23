import type { Meta, StoryObj } from '@storybook/react-vite';
import { AppFrame, BrokenPage, CheckoutPage, DetailPage, EmptyPage, FailedPage, FailedPartPage, FormPage, InboxPage, LandingPage, LessonPage, ListPage, LoadedPage, LoadingPage, OverviewPage, SettingsPage, SignInPage } from './pages/core/index.js';

/** The whole pages of Core, one file each in src/stories/pages/core, inside the app's own frame; contexts/grammars/core/layout.md links each one with its picture and its reasons. */
const meta: Meta = { title: 'Page examples/Core', globals: { grammarFamily: 'core' }, parameters: { grammar: { bleed: true } } };
export default meta;
type Story = StoryObj;

export const Overview: Story = { render: () => <AppFrame place="today"><OverviewPage /></AppFrame> };
export const List: Story = { render: () => <AppFrame place="customers"><ListPage /></AppFrame> };
export const Detail: Story = { render: () => <AppFrame place="customers"><DetailPage /></AppFrame> };
export const Inbox: Story = { render: () => <AppFrame place="inbox"><InboxPage /></AppFrame> };
export const Settings: Story = { render: () => <AppFrame place="settings"><SettingsPage /></AppFrame> };
export const SomethingBroken: Story = { render: () => <AppFrame place="settings"><BrokenPage /></AppFrame> };
export const FormToFill: Story = { render: () => <AppFrame place="customers"><FormPage /></AppFrame> };
export const NothingYet: Story = { render: () => <AppFrame place="customers"><EmptyPage /></AppFrame> };
export const Loading: Story = { render: () => <AppFrame place="settings"><LoadingPage /></AppFrame> };
export const Loaded: Story = { render: () => <AppFrame place="settings"><LoadedPage /></AppFrame> };
export const NotRead: Story = { render: () => <AppFrame place="settings"><FailedPage /></AppFrame> };
export const PartNotRead: Story = { render: () => <AppFrame place="settings"><FailedPartPage /></AppFrame> };
export const SignIn: Story = { render: () => <SignInPage /> };
export const Lesson: Story = { render: () => <LessonPage /> };
export const Checkout: Story = { render: () => <AppFrame place="settings"><CheckoutPage /></AppFrame> };
export const Landing: Story = { render: () => <LandingPage /> };
