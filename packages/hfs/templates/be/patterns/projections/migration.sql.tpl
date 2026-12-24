-- The @@name@@ read model: only its projection writes it, and a replay rebuilds it.
create table @@schema@@.@@nameSnake@@ (
    id uuid primary key
);

alter table @@schema@@.@@nameSnake@@ enable row level security;
alter table @@schema@@.@@nameSnake@@ force row level security;

create policy "@@nameSnake@@_@@appRole@@_select"
on @@schema@@.@@nameSnake@@ for select to @@appRole@@
using (id is not null);

create policy "@@nameSnake@@_@@appRole@@_insert"
on @@schema@@.@@nameSnake@@ for insert to @@appRole@@
with check (id is not null);

create policy "@@nameSnake@@_@@appRole@@_update"
on @@schema@@.@@nameSnake@@ for update to @@appRole@@
using (id is not null)
with check (id is not null);

revoke all on table @@schema@@.@@nameSnake@@ from public, anon, authenticated;
grant select, insert, update on table @@schema@@.@@nameSnake@@ to @@appRole@@;
