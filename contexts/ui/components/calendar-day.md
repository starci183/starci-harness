# Calendar day

## Job

Name one date's region without selecting a date.

## Choose

Which component: [pick/measure/calendar-day.role](../pick/measure/calendar-day.role.yaml) `calendar-day.choose.role`.

## Variants

There is no selection mode. The date-only value supplies the number; `isToday` reports the application's authoritative
current date, rather than selecting a theme tone.

## Size

The calendar heading uses the shared metadata ramp. It takes no size or paint prop.

## States

The required localized label names the full date. The current date has `aria-current="date"` and its native emphasis.
Cell commands stay separate and retain their own focus and pending states.

## Owner split

Grammar owns the native time element and date emphasis. Knowledge distinguishes a passive region heading from a
selection control. The app supplies the date, translated label and current-date fact.

## Rules

LAYOUT-2, TRUTH-1, ACCENT-1; CONTRIB-21 and the [Grammar laws](../../update/grammar/README.md#the-grammar-laws).
