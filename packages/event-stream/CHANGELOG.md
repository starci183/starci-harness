# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 0.3.0 - 2027-01-01

- Removed: the entry `@starci/event-stream/swr` and `EventStreamErrorCode` of the root. No app imports them; a hook of the app opens the stream.
  App follow-up: find `git grep -n "event-stream/swr"`.
