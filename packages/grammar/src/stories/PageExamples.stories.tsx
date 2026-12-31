import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  AppFrame, AppSettingsPage, BenchFrame, BrokenPage, CheckoutPage, ConnectPage, DetailPage, EmptyPage, FailedPage, FailedPartPage, FormPage, InboxPage, LandingPage, LessonPage, LoadedPage, LoadingPage, LogPage, OfficePage, OverviewPage, PeoplePage, SettingsPage, SignInPage,
} from './pages/core/index.js';

/** The whole pages of Core, one file each in src/stories/pages/core, inside the app's own frame. */
const meta: Meta = { title: 'Page examples/Core', globals: { grammarFamily: 'core' }, parameters: { grammar: { bleed: true } } };
export default meta;
type Story = StoryObj;

export const Overview: Story = { render: () => <AppFrame place="overview"><OverviewPage /></AppFrame> };
export const People: Story = { render: () => <AppFrame place="people"><PeoplePage /></AppFrame> };
export const Detail: Story = { render: () => <AppFrame place="people"><DetailPage /></AppFrame> };
export const Inbox: Story = { render: () => <AppFrame place="inbox"><InboxPage /></AppFrame> };
export const Office: Story = { render: () => <AppFrame place="chat"><OfficePage /></AppFrame> };
export const Settings: Story = { render: () => <AppFrame place="settings"><SettingsPage /></AppFrame> };
export const Log: Story = { render: () => <BenchFrame place="log"><LogPage /></BenchFrame> };
export const Connect: Story = { render: () => <BenchFrame place="connect"><ConnectPage /></BenchFrame> };
export const AppSettings: Story = { render: () => <BenchFrame place="stayline"><AppSettingsPage /></BenchFrame> };
export const SomethingBroken: Story = { render: () => <AppFrame place="settings"><BrokenPage /></AppFrame> };
export const FormToFill: Story = { render: () => <AppFrame place="people"><FormPage /></AppFrame> };
export const NothingYet: Story = { render: () => <AppFrame place="people"><EmptyPage /></AppFrame> };
export const Loading: Story = { render: () => <AppFrame place="settings"><LoadingPage /></AppFrame> };
export const Loaded: Story = { render: () => <AppFrame place="settings"><LoadedPage /></AppFrame> };
export const NotRead: Story = { render: () => <AppFrame place="settings"><FailedPage /></AppFrame> };
export const PartNotRead: Story = { render: () => <AppFrame place="settings"><FailedPartPage /></AppFrame> };
export const SignIn: Story = { render: () => <SignInPage /> };
export const Lesson: Story = { render: () => <LessonPage /> };
export const Checkout: Story = { render: () => <AppFrame place="settings"><CheckoutPage /></AppFrame> };
export const Landing: Story = { render: () => <LandingPage /> };
