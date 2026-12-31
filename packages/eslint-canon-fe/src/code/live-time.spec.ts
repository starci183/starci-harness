/** Specs of `no-app-relative-clock`. */
import assert from "node:assert/strict"
import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { noAppRelativeClock } from "./live-time.ts"

test("live time and countdowns use the Grammar clock while non-clock timers remain available", () => {
  const FEATURE = at("apps/web/src/features/pages/home/component.tsx")
  const LEAF = at("apps/web/src/components/leaves/UpdatedAt/index.tsx")
  const HOOK = at("apps/web/src/hooks/time/useNow.ts")
  const MODULE = at("apps/web/src/modules/time/index.ts")
  const clock = [{ messageId: "clock" }]
  assert.doesNotThrow(() => plainTester().run("no-app-relative-clock", noAppRelativeClock, {
    valid: [
      { filename: FEATURE, code: 'import { RelativeTime } from "@starci/grammar/common"; export const A = () => <RelativeTime dateTime="2026-10-25T13:00:00Z" locale="en" mode="countdown" format="digital" template="Offer ends in {time}" expiredLabel="Offer expired" fallback="Loading" />' },
      { filename: FEATURE, code: 'import { DropdownMenu, RelativeTime, WorkspaceShell } from "@starci/grammar/core"; const entries = [{ id: "workspace", label: "Workspace", mark: <Logo /> }]; export const A = () => <WorkspaceShell navigation={<Nav />} navigationLabel="Navigation" primaryLabel="Workspace" navigationDrawer={{ defaultOpen: false, title: "Navigation", openLabel: "Open navigation", closeLabel: "Close navigation", source: MenuGlyph, content: <Nav /> }} primary={<><DropdownMenu entries={entries} trigger={<Trigger />} /><RelativeTime dateTime="2026-10-25T12:00:00Z" locale="en" mode="relative" /><RelativeTime dateTime="2026-10-25T13:00:00Z" locale="en" mode="countdown" fallback="Pending" size="sm" tone="muted" /></>} />' },
      { filename: LEAF, code: 'import { RelativeTime } from "@starci/grammar/core"; export const UpdatedAt = () => <RelativeTime dateTime="2026-10-25T12:00:00Z" locale="en" />' },
      { filename: LEAF, code: 'import * as Grammar from "@starci/grammar/core"; export const UpdatedAt = () => <Grammar.RelativeTime dateTime="2026-10-25T12:00:00Z" locale="en" mode="countdown" />' },
      { filename: HOOK, code: "const timer = setInterval(() => step(), 16); const stop = () => clearInterval(timer)" },
      { filename: FEATURE, code: "const later = setTimeout(() => show(Date.now()), 1000)" },
      { filename: MODULE, code: "const parse = () => new Date('2026-10-25T12:00:00Z'); setInterval(() => show(parse()), 1000)" },
      { filename: HOOK, code: "const setInterval = (callback: () => void) => callback(); setInterval(() => show(Date.now()))" },
      { filename: HOOK, code: "const window = { setInterval: (callback: () => void) => callback() }; window.setInterval(() => show(Date.now()))" },
      { filename: HOOK, code: "const Date = { now: () => 5 }; setInterval(() => show(Date.now()), 1000)" },
      { filename: at("scripts/render.tsx"), code: "setInterval(() => show(Date.now()), 1000)" },
    ],
    invalid: [
      { filename: LEAF, code: "setInterval(() => show(Date.now()), 1000)", errors: clock },
      { filename: HOOK, code: "const tick = () => show(Date.now()); window.setInterval(tick, 1000)", errors: clock },
      { filename: MODULE, code: "globalThis.setInterval(() => show(new Date()), 1000)", errors: clock },
      { filename: HOOK, code: "self.setInterval(() => show(Date()), 1000)", errors: clock },
      { filename: HOOK, code: "setInterval(() => show(performance.now()), 1000)", errors: clock },
      { filename: HOOK, code: "const repeat = window.setInterval; const now = Date.now; repeat(() => show(now()), 1000)", errors: clock },
      { filename: HOOK, code: "const { setInterval: repeat } = globalThis; const { now } = Date; repeat(() => show(now()), 1000)", errors: clock },
      { filename: HOOK, code: "const { now: instant } = window.performance; const repeat = self['setInterval']; repeat(() => show(instant()), 1000)", errors: clock },
      { filename: HOOK, code: "const Clock = Date; setInterval(() => show(new Clock()), 1000)", errors: clock },
      { filename: HOOK, code: "const instant = () => Date.now(); const tick = () => show(instant()); setInterval(tick, 1000)", errors: clock },
      { filename: HOOK, code: "function tick() { show(Date.now()); setTimeout(tick, 1000) }", errors: clock },
      { filename: HOOK, code: "const tick = () => { setTimeout(() => { show(Date.now()); tick() }, 1000) }", errors: clock },
      { filename: HOOK, code: "function tick() { show(Date.now()); window.setTimeout(() => tick(), 1000) }", errors: clock },
      { filename: at("packages/other/src/time.ts"), code: "setInterval(() => show(Date.now()), 1000)", errors: clock },
      { filename: at("packages/app-ui/src/leaves/RelativeTime/index.tsx"), code: "const timer = setInterval(() => show(Date.now()), 1000)", errors: clock },
    ],
  }))
})
