# Changelog

## 0.1.0 - 2026-12-29

- Added: optional NestJS 11 module with @InjectExeca() and an overridable EXECA provider. App follow-up: import ExecaModule in the process integration to inject the client.
- Added: run and runSync for literal arguments with controlled environments, binary or streaming data and cancellation. App follow-up: use @starci/execa in the process adapter of an app that launches commands. Check the result for failures.
