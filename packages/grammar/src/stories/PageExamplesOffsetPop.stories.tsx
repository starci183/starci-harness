import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import { BrokenPage, DetailPage, EmptyPage, FinishPage, FormPage, HomePage, ListPage, OrderPage, Place, PracticePage, SettingsPage, SignInPage, TalkPage } from './pages/offset-pop/index.js';

/** The whole pages of Offset Pop, one file each in src/stories/pages/offset-pop; contexts/grammars/offset-pop/layout.md prints them. */
const meta: Meta = { title: 'Page examples/Offset Pop', globals: { grammarFamily: 'offset-pop' }, parameters: { grammar: { bleed: true } } };
export default meta;
type Story = StoryObj;

/** Chooses an answer of the practice question and checks it, as a thumb would. */
const answer = (name: RegExp): NonNullable<Story['play']> => async ({ canvasElement }) => {
  const screen = within(canvasElement);
  await userEvent.click(await screen.findByRole('radio', { name }));
  await userEvent.click(await screen.findByRole('button', { name: 'Kiểm tra' }));
  (document.activeElement as HTMLElement | null)?.blur();
};

/** Places words in the order given and leaves the question unchecked. */
const place = (...words: readonly string[]): NonNullable<Story['play']> => async ({ canvasElement }) => {
  for (const name of words) await userEvent.click(await within(canvasElement).findByRole('button', { name }));
  (document.activeElement as HTMLElement | null)?.blur();
};

export const SignIn: Story = { render: () => <SignInPage /> };
export const Home: Story = { render: () => <Place at="road"><HomePage /></Place> };
export const Practice: Story = { render: () => <PracticePage /> };
export const PracticeRight: Story = { render: () => <PracticePage />, play: answer(/I'd like/u) };
export const PracticeWrong: Story = { render: () => <PracticePage />, play: answer(/I am/u) };
export const WordOrder: Story = { render: () => <OrderPage />, play: place("I'd like", 'a bowl of pho,') };
export const WordOrderRight: Story = { render: () => <OrderPage />, play: place("I'd like", 'a bowl of pho,', 'no', 'onions,', 'please.', 'Kiểm tra') };
export const Finish: Story = { render: () => <FinishPage /> };
export const Talk: Story = { render: () => <TalkPage /> };
export const List: Story = { render: () => <Place at="road"><ListPage /></Place> };
export const Detail: Story = { render: () => <Place at="road"><DetailPage /></Place> };
export const Settings: Story = { render: () => <Place at="me"><SettingsPage /></Place> };
export const Form: Story = { render: () => <FormPage />, play: async ({ canvasElement }) => { await userEvent.click(await within(canvasElement).findByRole('radio', { name: /10 phút/u })); (document.activeElement as HTMLElement | null)?.blur(); } };
export const Broken: Story = { render: () => <BrokenPage /> };
export const Empty: Story = { render: () => <Place at="review"><EmptyPage /></Place> };
