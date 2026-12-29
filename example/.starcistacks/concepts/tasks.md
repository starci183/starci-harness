# Tasks

After signing in, each person can manage a private task list on the home page.

## Terms

- A **task** is one item on the list. The **owner** is the signed-in user who created it.
- An **open** task still needs work. A **done** task stays on the list and can be reopened.

## Data

- Each row in `public.tasks` has a UUID primary key `id` and an indexed `owner_user_id` referencing `auth.users(id)`.
- `title` holds the text. The boolean `done` starts as `false`. `created_at` records creation and `updated_at` tracks edits.
- Deleting a task removes its row. Deleting a user removes that user's tasks.

## Naming

The GraphQL query `tasks(input: PageArgs!)` returns `nodes` and `pageInfo`. Mutations use a verb and the singular noun
(`createTask`, `updateTask`, `deleteTask`). Each task exposes `id`, `title` and `done`.

## Rules

1. The API takes the owner from the verified session. It scopes every read and change to that user.
   Updates and deletions report other users' tasks as missing to protect their privacy.
2. The client supplies a UUID and title for each new task. The API rejects duplicate IDs so a retry cannot overwrite a task.
3. On creation and edit, trim surrounding whitespace and require 1–120 Unicode code points in the remaining title.
   This keeps titles short and prevents blank entries.
4. Sort by `created_at` and then `id`, both descending. Request 1–100 items with `first`.
   If `hasNextPage` is true, pass `endCursor` as `after` for the same user. The ID breaks ties across page boundaries.
5. An update replaces both editable fields. To keep the completion state when renaming a task, send its ID, new title and current `done` value.
6. The home page asks for confirmation before deletion because deletion removes the row.

## Example

Creating `"  Draft plan  "` adds an open task titled `Draft plan`. Marking it done keeps it on the list.
Cancelling the delete confirmation leaves it there, still done.

## Don't / Instead

Don't accept an owner ID from the browser. Use the verified user ID alongside the task ID when updating or deleting.

## Where

- `db/migrations/core/` defines the table and its index.
- `be/src/modules/domain/tasks/` holds task rules and persistence.
- `be/src/features/api/tasks/` handles GraphQL requests. `be/src/modules/platform/pagination/` provides cursors.
- `fe/apps/web/src/modules/api/graphql/` and `fe/apps/web/src/hooks/` connect the list and editor to the API.
- `fe/apps/web/src/features/pages/AppHomePage/` and `fe/apps/web/src/components/blocks/TaskList/` show the list.
- `fe/apps/web/src/features/overlays/TaskEditorOverlay/` and `fe/apps/web/src/features/overlays/TaskDeleteOverlay/` handle edits and deletions.

Related: [conventions](conventions.md).
