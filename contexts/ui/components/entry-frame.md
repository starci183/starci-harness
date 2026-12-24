# Entry frame

## Job

Hold one bounded entry task, alone or beside its artwork.

`EntryFrame` owns the page's main landmark, its layout, form measure and mobile reading flow. The app supplies
the artwork and its content; the frame adds no copy or control. It serves account access, billing enrolment and game
account setup through the same structure.

## Choose

Which component: [pick/choose/entry-frame.role](../pick/choose/entry-frame.role.yaml) `entry-frame.choose.role`.

Held by candidate checks: the form is bounded; in `split` the context pane is visible on desktop, its two tracks are equal, and below the split the identity is compact.

## Anatomy

In `split`, `artwork` and `intro` form one contextual pane on desktop. Below the desktop split that pane is hidden and `identity`
appears above the form. `tools` sits at the top trailing edge; `footer` remains below the vertically centred form.
In `centred` there is no such pane: `identity` and `tools` share one bar at the top, the form stands in the middle of the page and `footer` below it.
`children` is the form or its outcome, at the same bounded measure in every state. The required `label` names
the main landmark. An outer `WorkspaceShell` or another main landmark does not wrap it.

Artwork composition is the app's asset work. The app's own div inside a sanctioned `Fragment` can crop and position decorative assets inside
the `artwork` slot; it owns none of the entry frame's tracks, form bounds or mobile visibility.

## Capability questions

`Page` and `WorkspaceShell` own normal application chrome; `Grid` owns relations among regions. None owns a full-height
entry task's conditional identity pane, bounded centred form, top tools and bottom support. No existing kind covers
that job. The role is a frame, so its named slots and form children are the frame's content boundary. A hand-written
entry layout would leave the region's structure to each app, contrary to LAYOUT-2. Publishing this owner removes that
structural choice from app frames while retaining app-owned artwork and copy.

## Variants

`layout="split"` (the default) needs `artwork` and `intro`. `layout="centred"` is for an entry with no art; the type refuses both slots there.

## Size

The form and intro measures are the entry-role ramps. The frame owns the desktop transition; the caller sets no size.

## States

The frame has no unresolved data of its own. Its form keeps its own loading, failure and outcome components; the same
slots remain in place. The package stories show ready, loading, failure and long copy in both families. At phone width
the context pane of `split` is hidden and identity stays visible; at desktop width the two panes are equal and the identity is
drawn by the artwork. Pictures remain subject to the Grammar's manual visual review.

## Owner split

The Grammar owns tracks, bounds, insets and responsive visibility. Knowledge chooses this role for an entry task.
The app supplies its form, translated copy, identity, legal navigation and artwork inside those boundaries.

## Rules

LAYOUT-2, RESPONSIVE-1, PADDING-7; CONTRIB-21 and the [Grammar laws](../../update/grammar/README.md#the-grammar-laws).
