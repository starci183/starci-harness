# Entry frame

Contract: [EntryFrame](../../grammar/role/entry-frame.yaml).

## Job
Hold one bounded entry task, alone or beside its artwork: account access, billing enrolment, game account setup.

## Choose

Which component: [pick/choose/entry-frame.role](../pick/choose/entry-frame.role.yaml) `entry-frame.choose.role`. `layout="split"` (the default) needs `artwork` and `intro`; `layout="centred"` is for an entry with no art.

## Use
- **It is the page's main landmark**, named by the required `label`: no `WorkspaceShell` and no other main landmark wraps it. `Page` and `WorkspaceShell` own normal application chrome; this frame is for the task that has none.
- **`children`** is the form or its outcome. The form keeps its own loading, failure and outcome components, and every slot stays in place while they change.
- **`identity`** is what a phone shows in place of the artwork. **`tools`** holds the language or theme control, **`footer`** the legal navigation.
- **Artwork** is the app's asset work. The app's own div inside a sanctioned `Fragment` can crop and position decorative assets inside the `artwork` slot; it owns none of the frame's tracks.

## Rules
LAYOUT-2, RESPONSIVE-1, PADDING-7.
