# Calendar day

Contract: [CalendarDay](../../grammar/role/calendar-day.yaml).

## Job
Name one date's region without selecting a date.

## Choose

Which component: [pick/measure/calendar-day.role](../pick/measure/calendar-day.role.yaml) `calendar-day.choose.role`.

There is no selection mode. The date-only value supplies the number, the required localized `label` names the full date, and `isToday` reports the application's authoritative current date, never a look. The cell's commands stay separate.

## Rules
LAYOUT-2, TRUTH-1, ACCENT-1.
