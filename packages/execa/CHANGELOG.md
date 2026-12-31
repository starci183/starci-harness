# Changelog

## 0.2.0 - 2027-01-01

- Removed: the entry `@starci/execa/nest`. No app imports it; the process adapter of the app calls `run` of the root.
  App follow-up: find `git grep -n "execa/nest"`.

## 0.1.0 - 2026-12-29

- Fixed: startProcess reports a start the system refuses, such as an argument that is too long, with error and close. App follow-up: none.
- Added: startProcess returns the native child for stream and file descriptor owners. App follow-up: use the original open descriptor for a backup file or lock.
- Fixed: on Windows an explicit environment keeps absent PATH and profile values empty. SystemRoot remains available for Windows startup. App follow-up: specify every required environment value.
- Added: resolveExecutable for Windows and POSIX. App follow-up: resolve the job executable before launch to distinguish an unavailable command from exit code 1.
- Added: optional NestJS 11 module with @InjectExeca() and an overridable EXECA provider. App follow-up: import ExecaModule in the process integration to inject the client.
- Added: run and runSync for literal arguments with controlled environments, binary or streaming data and cancellation. App follow-up: use @starci/execa in the process adapter of an app that launches commands. Check the result for failures.
