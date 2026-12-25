import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { userEvent } from 'storybook/test';
import * as G from '../common/index.js';
import { Matrix, SettingsGlyph, SignOutGlyph, State, TrashGlyph, UserGlyph, noop } from './fixtures.js';

/**
 * Overlays and feedback. Every overlay story opens by default so the surface is visible, and every
 * overlay portals into the nearest `.grammar-common-root` — the toolbar family root here — so the
 * family scope, tokens and theme still apply to it. `Toaster` must likewise be mounted inside the root.
 */
const meta: Meta = {
  title: 'Overlays',
};
export default meta;

type Story = StoryObj;

const openParameters = { grammar: { minHeight: '38rem' } };

export const Alert: Story = {
  render: () => (
    <Matrix maxWidth={560}>
      <State label="Tones" direction="column">
        <G.Alert title="Heads up" description="Informative is the default tone: neutral grey, never the accent pair." />
        <G.Alert tone="accent" title="New" description="Accent is the brand band for a welcome or something new." />
        <G.Alert tone="affirmative" title="Saved" description="Your changes are live." />
        <G.Alert tone="cautionary" title="Almost full" description="You have used 90% of your storage." />
        <G.Alert tone="negative" title="Payment failed" description="Update the card on file to keep access." />
        <G.Alert tone="neutral" title="Neutral notice" />
        <G.Alert tone="pending" title="Syncing" description="This can take a minute." />
        <G.Alert tone="unavailable" title="Unavailable" description="This is not offered on your plan." />
      </State>
      <State label="Pending" direction="column">
        <G.Alert tone="pending" title="Syncing" description="This can take a minute." />
      </State>
      <State label="With action and dismiss" direction="column">
        <G.Alert tone="cautionary" title="New version available" action={{ label: 'Reload', onAction: noop }} dismissLabel="Dismiss" onDismiss={noop} />
      </State>
      <State label="Every action takes the banner's tone (0.55.1): one step over the soft fill, the tone's ink at 500" direction="column">
        <G.Alert title="Update available" description="A new version is ready." action={{ label: 'Refresh', onAction: noop }} />
        <G.Alert tone="negative" title="Unable to connect" description="Check your connection." action={{ label: 'Retry', onAction: noop }} />
        <G.Alert tone="affirmative" title="Saved" action={{ label: 'View', onAction: noop }} />
        <G.Alert tone="cautionary" title="A capability is off" description="Turn it back on to answer order questions." action={{ label: 'Enable', onAction: noop }} />
      </State>
    </Matrix>
  ),
};

/**
 * Alert actions in the banner's tone (0.55.1): several EQUAL actions (`actions`) are tinted buttons and none is primary; one action and a second
 * decision take the same tint; a destructive action stays `danger`. Switch the theme to see the dark pair: the tint is a film of the banner's ink, so it holds there too.
 */
export const AlertActionsInTone: Story = {
  name: 'Alert actions in tone (0.55.1)',
  render: () => (
    <Matrix maxWidth={640}>
      <State label="Several equal actions, none primary (info)" direction="column">
        <G.Alert
          tone="informative"
          title="This room has no agent yet"
          description="Messages here reach only the people in the room. Ask an agent in its own room."
          actions={[
            { label: 'Message Ads', href: '#ads' },
            { label: 'Message Customer care', href: '#care' },
            { label: 'Message Social', onAction: noop },
          ]}
        />
      </State>
      <State label="Each tone" direction="column">
        <G.Alert tone="accent" title="New: weekly digest" actions={[{ label: 'Turn on', onAction: noop }, { label: 'Preview', onAction: noop }]} />
        <G.Alert tone="affirmative" title="Channel connected" actions={[{ label: 'Open inbox', onAction: noop }, { label: 'Invite a teammate', onAction: noop }]} />
        <G.Alert tone="cautionary" title="Credits are running low" action={{ label: 'Top up', onAction: noop }} dismissLabel="Dismiss" onDismiss={noop} />
        <G.Alert tone="negative" title="The sync failed" description="Nothing was lost." action={{ label: 'Try again', onAction: noop }} />
        <G.Alert tone="neutral" title="Using the default departments" action={{ label: 'Edit', onAction: noop }} />
      </State>
      <State label="A decision with a second action; a destructive action stays danger" direction="column">
        <G.Alert tone="cautionary" title="Approve this quote?" action={{ label: 'Approve', onAction: noop }} secondaryAction={{ label: 'Reject', onAction: noop }} />
        <G.Alert tone="negative" title="This channel is broken" action={{ label: 'Disconnect', onAction: noop, isDestructive: true }} />
      </State>
      <State label="A Button placed in the copy takes the tint too" direction="column">
        <G.Alert tone="informative" title="Read the guide" description={<G.Button variant="border" onPress={noop}>Open the guide</G.Button>} />
      </State>
    </Matrix>
  ),
};

export const Dialog: Story = {
  parameters: openParameters,
  render: () => (
    <G.Dialog
      defaultOpen
      title="Rename project"
      description="The new name is visible to everyone on the team."
      closeLabel="Close"
      trigger={<G.Button variant="border">Rename project</G.Button>}
      footer={(close) => (
        <>
          <G.Button variant="border" onPress={close}>Cancel</G.Button>
          <G.Button variant="primary" onPress={close}>Save</G.Button>
        </>
      )}
    >
      <G.Input id="dialog-name" name="name" label="Project name" defaultValue="Quarterly plan" />
    </G.Dialog>
  ),
};

const ControlledDialogDemo = () => {
  const [open, setOpen] = useState(true);
  return (
    <>
      <G.Button variant="border" onPress={() => setOpen(true)}>Rename project</G.Button>
      <G.Dialog
        isOpen={open}
        onOpenChange={setOpen}
        title="Rename project"
        description="App state owns this dialog; it mounts no trigger child and no trigger root."
        closeLabel="Close"
        footer={(close) => <G.Button variant="primary" onPress={close}>Save</G.Button>}
      >
        <G.Input id="dialog-controlled-name" name="name" label="Project name" defaultValue="Quarterly plan" />
      </G.Dialog>
    </>
  );
};

export const DialogControlled: Story = {
  name: 'Dialog (controlled, no trigger)',
  parameters: openParameters,
  render: () => <ControlledDialogDemo />,
};

export const DialogSmallNotDismissable: Story = {
  name: 'Dialog (small, not dismissable)',
  parameters: openParameters,
  render: () => (
    <G.Dialog
      defaultOpen
      size="sm"
      isDismissable={false}
      isKeyboardDismissDisabled
      title="Session expired"
      description="Sign in again to continue."
      trigger={<G.Button>Show</G.Button>}
      footer={(close) => <G.Button variant="primary" width="fill" onPress={close}>Sign in</G.Button>}
    />
  ),
};

export const AlertDialog: Story = {
  parameters: openParameters,
  render: () => (
    <G.AlertDialog
      defaultOpen
      tone="negative"
      title="Delete this project?"
      description="Its documents and history are removed for everyone. This cannot be undone."
      confirmLabel="Delete project"
      cancelLabel="Keep project"
      onConfirm={async () => 'done'}
      trigger={<G.Button variant="border">Delete project</G.Button>}
    />
  ),
};

const ControlledAlertDialogDemo = () => {
  const [open, setOpen] = useState(true);
  return (
    <>
      <G.Button variant="border" onPress={() => setOpen(true)}>Delete project</G.Button>
      <G.AlertDialog
        isOpen={open}
        onOpenChange={setOpen}
        tone="negative"
        title="Delete this project?"
        description="App state owns this confirmation; it mounts no trigger child and no trigger root."
        confirmLabel="Delete project"
        cancelLabel="Keep project"
        onConfirm={async () => 'done'}
      />
    </>
  );
};

export const AlertDialogControlled: Story = {
  name: 'AlertDialog (controlled, no trigger)',
  parameters: openParameters,
  render: () => <ControlledAlertDialogDemo />,
};

export const AlertDialogPending: Story = {
  name: 'AlertDialog (pending once confirmed)',
  parameters: openParameters,
  render: () => (
    <G.AlertDialog
      defaultOpen
      tone="cautionary"
      title="Leave the team?"
      description="You will lose access to shared projects."
      confirmLabel="Leave"
      cancelLabel="Stay"
      onConfirm={() => new Promise<G.ActOutcome>(() => undefined)}
      trigger={<G.Button variant="border">Leave team</G.Button>}
    />
  ),
};

const FilterFields = () => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
    <G.CheckboxGroup
      label="Status"
      options={[{ value: 'active', label: 'Active' }, { value: 'draft', label: 'Draft' }, { value: 'archived', label: 'Archived' }]}
      defaultValue={['active']}
    />
    <G.Select label="Owner" options={[{ id: 'me', label: 'Me' }, { id: 'team', label: 'My team' }]} defaultValue="me" />
  </div>
);

export const Drawer: Story = {
  parameters: openParameters,
  render: () => (
    <G.Drawer
      defaultOpen
      placement="right"
      title="Filters"
      description="Narrow the list."
      closeLabel="Close filters"
      trigger={<G.Button variant="border">Filters</G.Button>}
      footer={(close) => (
        <>
          <G.Button variant="border" onPress={close}>Clear</G.Button>
          <G.Button variant="primary" onPress={close}>Apply</G.Button>
        </>
      )}
    >
      <FilterFields />
    </G.Drawer>
  ),
};

const ControlledDrawerDemo = () => {
  const [open, setOpen] = useState(true);
  return (
    <>
      <G.Button variant="border" onPress={() => setOpen(true)}>Filters</G.Button>
      <G.Drawer
        isOpen={open}
        onOpenChange={setOpen}
        placement="right"
        title="Filters"
        description="App state owns this drawer; it mounts no trigger child and no trigger root."
        closeLabel="Close filters"
        footer={(close) => <G.Button variant="primary" onPress={close}>Apply</G.Button>}
      >
        <FilterFields />
      </G.Drawer>
    </>
  );
};

export const DrawerControlled: Story = {
  name: 'Drawer (controlled, no trigger)',
  parameters: openParameters,
  render: () => <ControlledDrawerDemo />,
};

export const DrawerBottomSheet: Story = {
  name: 'Drawer (bottom sheet with handle)',
  parameters: openParameters,
  render: () => (
    <G.Drawer
      defaultOpen
      placement="bottom"
      showHandle
      title="Share"
      closeLabel="Close"
      trigger={<G.Button variant="border">Share</G.Button>}
    >
      <G.Text>Anyone with the link can view.</G.Text>
    </G.Drawer>
  ),
};

const MenuDemo = () => {
  const [sort, setSort] = useState<readonly string[]>(['recent']);
  const [language, setLanguage] = useState<readonly string[]>(['de']);
  const [view, setView] = useState<readonly string[]>(['list', 'preview']);
  return (
    <G.DropdownMenu
      defaultOpen
      trigger={<G.Button variant="border">Options</G.Button>}
      entries={[
        { id: 'profile', label: 'Profile', iconSource: UserGlyph, shortcut: ['command', 'P'] },
        { id: 'settings', label: 'Settings', iconSource: SettingsGlyph, description: 'Account and privacy' },
        { id: 'locked', label: 'Billing', isDisabled: true },
        {
          kind: 'section',
          id: 'sort',
          label: 'Sort by',
          selection: { mode: 'single', selectedIds: sort, onChange: setSort },
          items: [{ id: 'recent', label: 'Most recent' }, { id: 'name', label: 'Name' }],
        },
        {
          kind: 'section',
          id: 'view',
          label: 'Show (multiple selection)',
          selection: { mode: 'multiple', selectedIds: view, onChange: setView },
          items: [{ id: 'list', label: 'List' }, { id: 'preview', label: 'Preview' }, { id: 'hidden', label: 'Hidden files', isDisabled: true }],
        },
        {
          kind: 'section',
          id: 'language',
          label: 'Language',
          selection: { mode: 'single', selectedIds: language, onChange: setLanguage },
          items: [{ id: 'de', label: 'Deutsch' }, { id: 'en', label: 'English' }],
        },
        { kind: 'section', id: 'danger', items: [{ id: 'delete', label: 'Delete', tone: 'danger', iconSource: TrashGlyph }] },
      ]}
      onAction={noop}
    />
  );
};

/** HeroUI's Dropdown docs examples in one menu: icons, descriptions, shortcuts, sections, single and multiple selection, a danger item. */
export const DropdownMenu: Story = {
  parameters: openParameters,
  render: () => <MenuDemo />,
};

const workspaceMark = (
  <svg viewBox="0 0 32 32" fill="currentColor">
    <path d="M4 4h10v10H4zm14 0h10v10H18zM4 18h10v10H4zm14 0h10v10H18z" />
  </svg>
);

const wideMark = (
  <svg viewBox="0 0 48 24" fill="currentColor">
    <path d="M0 0h20v24H0zm28 0h20v24H28z" />
  </svg>
);

export const DropdownMenuMarks: Story = {
  name: 'DropdownMenu (marks share the icon slot)',
  parameters: openParameters,
  render: () => (
    <G.DropdownMenu
      defaultOpen
      trigger={<G.Button variant="border">Workspace</G.Button>}
      entries={[
        { id: 'studio', label: 'Studio', mark: workspaceMark },
        { id: 'design', label: 'Design team', description: 'Wide artwork stays contained', mark: wideMark },
        { id: 'archived', label: 'Archived workspace', mark: workspaceMark, isDisabled: true },
        { id: 'settings', label: 'Settings', description: 'A glyph uses the same size and alignment', iconSource: SettingsGlyph },
      ]}
      onAction={noop}
    />
  ),
};

const AvatarMenuDemo = () => {
  const [workspace, setWorkspace] = useState<readonly string[]>(['hakuen']);
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
      <G.DropdownMenu
        defaultOpen
        placement="bottom end"
        trigger={<G.Avatar name="Alex Morgan" onPress={() => undefined} />}
        entries={[
          {
            kind: 'section',
            id: 'workspace',
            label: 'Workspace',
            selection: { mode: 'single', selectedIds: workspace, onChange: setWorkspace },
            items: [
              { id: 'hakuen', label: 'Hakuen', description: 'Owner', mark: <G.Avatar name="Hakuen" size="sm" shape="rounded" isDecorative /> },
              { id: 'tedo', label: 'Tedo Studio', description: 'Member', mark: <G.Avatar name="Tedo Studio" size="sm" shape="rounded" isDecorative /> },
            ],
          },
          {
            kind: 'section',
            id: 'account',
            items: [
              { id: 'profile', label: 'Profile', description: 'Name, photo and language', iconSource: UserGlyph },
              { id: 'settings', label: 'Settings', description: 'Account and privacy', iconSource: SettingsGlyph },
            ],
          },
          { kind: 'section', id: 'session', items: [{ id: 'sign-out', label: 'Sign out', tone: 'danger', iconSource: SignOutGlyph }] },
        ]}
        onAction={noop}
      />
    </div>
  );
};

/**
 * The entry model on an avatar menu: a workspace section (single selection, an identity in the `mark` slot), an account section
 * (a Heroicons glyph and a description) and sign out (`tone: 'danger'` with a glyph). Grammar puts HeroUI's own `Separator` between the
 * sections, draws the glyph in the leading position at 20px (size-5) and the selection check where HeroUI puts it; the app passes no
 * separator, no className and no size.
 */
const SwitchMenuDemo = () => {
  const [assistant, setAssistant] = useState(true);
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
      <G.DropdownMenu
        defaultOpen
        placement="bottom end"
        trigger={<G.Avatar name="Alex Morgan" onPress={() => undefined} />}
        entries={[
          {
            kind: 'section',
            id: 'account',
            items: [
              { id: 'profile', label: 'Profile', iconSource: UserGlyph },
              { id: 'settings', label: 'Settings', iconSource: SettingsGlyph },
            ],
          },
          { kind: 'switch', id: 'assistant', label: 'Show the assistant', description: 'The guide bubble on every page', isSelected: assistant, onChange: setAssistant },
          { kind: 'section', id: 'session', items: [{ id: 'sign-out', label: 'Sign out', tone: 'danger', iconSource: SignOutGlyph }] },
        ]}
        onAction={noop}
      />
    </div>
  );
};

/** A switch entry: the row is a menuitemcheckbox with a Switch at its end; pressing the row toggles it and the menu stays open. */
export const DropdownMenuSwitch: Story = {
  name: 'DropdownMenu (switch entry in the account menu)',
  parameters: openParameters,
  render: () => <SwitchMenuDemo />,
};

export const DropdownMenuAvatar: Story = {
  name: 'DropdownMenu (avatar menu: workspace, account, sign out)',
  parameters: openParameters,
  render: () => <AvatarMenuDemo />,
};

export const Popover: Story = {
  parameters: openParameters,
  render: () => (
    <div style={{ paddingTop: '1rem' }}>
      <G.Popover
        defaultOpen
        showArrow
        title="Keyboard shortcuts"
        trigger={<G.Button variant="border">Shortcuts</G.Button>}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <G.Text role="body">Search <G.Kbd keys={['command', 'K']} /></G.Text>
          <G.Text role="body">New document <G.Kbd keys={['command', 'N']} /></G.Text>
        </div>
      </G.Popover>
    </div>
  ),
};

export const DisabledButtonReason: Story = {
  name: 'Tooltip (disabled Button with a reason)',
  render: () => (
    <Matrix>
      <State label="disabledReason: hover or focus the wrapper for the words; they are also its accessible description">
        <div style={{ paddingTop: '2.5rem' }}>
          <G.Button variant="primary" isDisabled disabledReason="Add a title before publishing." onPress={noop}>Publish</G.Button>
        </div>
      </State>
      <State label="Full width">
        <div style={{ paddingTop: '2.5rem', width: '16rem' }}>
          <G.Button variant="primary" width="fill" isDisabled disabledReason="Pick a plan first." onPress={noop}>Continue</G.Button>
        </div>
      </State>
    </Matrix>
  ),
  play: async ({ canvasElement }) => {
    const wrappers = [...canvasElement.querySelectorAll<HTMLElement>('[data-grammar-tooltip-disabled-trigger="true"]')];
    for (const wrapper of wrappers) {
      const button = wrapper.querySelector<HTMLElement>('[data-component="Button"]');
      if (button === null) throw new Error('The wrapper must hold the Button');
    }
    const [first, second] = wrappers;
    if (first === undefined || second === undefined) throw new Error('Both wrappers must render');
    // React Aria opens a tooltip on hover only once the pointer has moved (pointer modality), as a real mouse does.
    await userEvent.hover(canvasElement);
    await userEvent.hover(first);
    await userEvent.unhover(first);
    // Tab to the second wrapper: the platform skips the disabled Buttons, the wrappers take the keyboard stops.
    first.focus();
    await userEvent.tab();
    second.blur();
  },
};

export const Tooltip: Story = {
  render: () => (
    <Matrix>
      <State label="Top (revealed on focus)">
        <div style={{ paddingTop: '2.5rem' }}>
          <G.Tooltip content="Search everything" placement="top" trigger={<G.Button variant="border">Search</G.Button>} />
        </div>
      </State>
      <State label="Bottom">
        <G.Tooltip content="Open settings" placement="bottom" trigger={<G.IconButton source={SettingsGlyph} label="Settings" />} />
      </State>
    </Matrix>
  ),
  play: ({ canvasElement }) => {
    const trigger = canvasElement.querySelector<HTMLElement>('[data-grammar-tooltip-trigger] button');
    trigger?.focus();
  },
};

const record = (id: string, options: G.ToastOptions): G.ToastRecord => ({ ...options, id, version: 1 });

/* The four toast kinds: an error, a success and a warning on their tone's soft pair; info on the white surface with the muted mark. */
const kind = (label: string, toasts: readonly G.ToastOptions[]): Story => ({
  render: () => (
    <Matrix maxWidth={420}>
      <State label={label} direction="column">
        {toasts.map((options, index) => (
          <G.Toast key={index} toast={record(`t${index}`, { ...options, timeout: 0 })} dismissLabel="Đóng" onDismiss={noop} />
        ))}
      </State>
    </Matrix>
  ),
});

export const ToastError: Story = kind('Error (x-circle, danger soft pair, stays until closed)', [
  { title: 'Nhà cung cấp từ chối thao tác này.', tone: 'negative' },
  { title: 'Chưa gửi được tin nhắn', description: 'Mất kết nối mạng. Hãy thử lại sau ít phút, tin nháp vẫn được giữ.', tone: 'negative', action: { label: 'Thử lại', onAction: noop } },
]);

export const ToastSuccess: Story = kind('Success (check-circle, success soft pair, 5 s)', [
  { title: 'Đã lưu thay đổi', tone: 'affirmative' },
  { title: 'Đã lưu trữ cuộc trò chuyện', description: 'Bạn có thể tìm lại trong mục Lưu trữ.', tone: 'affirmative', action: { label: 'Hoàn tác', onAction: noop } },
]);

export const ToastWarning: Story = kind('Warning (exclamation-triangle, warning soft pair)', [
  { title: 'Sắp hết dung lượng', description: 'Đã dùng 90% dung lượng của gói.', tone: 'cautionary' },
]);

export const ToastInfo: Story = kind('Info (information-circle, white surface, muted mark, 5 s)', [
  { title: 'Đã sao chép liên kết', tone: 'informative' },
  { title: 'Có phiên bản mới', description: 'Tải lại trang để dùng.', tone: 'neutral', action: { label: 'Tải lại', onAction: noop } },
  { title: 'Đang kiểm tra kết nối', tone: 'pending' },
]);

const stackedQueue = () => {
  const queue = G.createToastQueue();
  queue.add({ title: 'Đã sao chép liên kết', tone: 'informative', timeout: 0 });
  queue.add({ title: 'Đã lưu thay đổi', tone: 'affirmative', timeout: 0 });
  queue.add({ title: 'Sắp hết dung lượng', description: 'Đã dùng 90% dung lượng của gói.', tone: 'cautionary', timeout: 0 });
  queue.add({ title: 'Đã bật lại tài khoản', tone: 'affirmative', timeout: 0 });
  queue.add({ title: 'Nhà cung cấp từ chối thao tác này.', tone: 'negative', action: { label: 'Thử lại', onAction: noop } });
  return queue;
};

const ToasterDemo = () => {
  const [queue] = useState(stackedQueue);
  return (
    <div style={{ display: 'flex', gap: '0.75rem' }}>
      <G.Button variant="border" onPress={() => queue.add({ title: 'Đã đặt lời nhắc', tone: 'informative' })}>Add toast</G.Button>
      <G.Button variant="border" onPress={() => queue.clear()}>Clear</G.Button>
      <G.Toaster label="Thông báo" dismissLabel="Đóng" moreLabel={(count) => `+${count} thông báo`} queue={queue} placement="bottom-end" />
    </div>
  );
};

/* Five toasts: three drawn, newest at the bottom, the two older ones one "+2 thông báo" row on top. */
export const Toaster: Story = {
  name: 'Toast stack (5 toasts, +N row)',
  parameters: openParameters,
  render: () => <ToasterDemo />,
};

export const ToasterPhone: Story = {
  name: 'Toast stack at 390 (full-width bottom)',
  parameters: {
    ...openParameters,
    viewport: { options: { phone390: { name: 'Phone 390 x 844', styles: { width: '390px', height: '844px' }, type: 'mobile' } } },
  },
  globals: { viewport: { value: 'phone390', isRotated: false } },
  render: () => <ToasterDemo />,
};

const ToasterMetaDemo = () => {
  const run = () => {
    const id = G.toastQueue.add({ title: 'Đang kiểm tra kết nối', tone: 'pending' });
    setTimeout(() => G.toastQueue.replace(id, { title: 'Kết nối hoạt động tốt', meta: 'Phản hồi 120 ms', tone: 'affirmative' }), 1200);
  };
  return (
    <div style={{ display: 'flex', gap: '0.75rem' }}>
      <G.Button variant="border" onPress={run}>Check</G.Button>
      <G.Button variant="border" onPress={() => G.toastQueue.add({ title: 'Nhà cung cấp từ chối thao tác này.', tone: 'negative', action: { label: 'Thử lại', onAction: noop } })}>Fail</G.Button>
      <G.Button variant="border" onPress={() => G.toastQueue.clear()}>Clear</G.Button>
      <G.Toaster label="Thông báo" dismissLabel="Đóng" moreLabel={(count) => `+${count} thông báo`} />
    </div>
  );
};

export const ToasterWithMeta: Story = {
  parameters: openParameters,
  render: () => <ToasterMetaDemo />,
};
