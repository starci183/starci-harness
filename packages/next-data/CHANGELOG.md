# Changelog

Versioned history starts at beta; earlier history is in git.

## 0.2.4 - 2026-12-24

- Comments only: what the public config does is unchanged.

## 0.2.3 - 2026-12-22

- Added `useReadFailure(error)` and its pure `readFailureOf`: a failed read is `offline`, `failed`, `forbidden` or `missing`, the `reason` of the Grammar's `EmptyNotice`. With no answer from the API while the browser says it is online, the hook asks the site once (`canReachSite`).

## 0.2.2 - 2026-12-16

- Require `react >=19` as a peer dependency and align dev `eslint` to `10.17.0`.

## 0.2.1 - 2026-11-25

- The data helpers of a StarCi Next.js front end over SWR: polling, viewer and tenant keys, skeleton gate, timed fetcher and public env.
