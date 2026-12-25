# Changelog

## 0.1.0 - 2026-12-25

- Added: `MonitorModule` and `parseMonitorConfig`. One registration measures requests, GraphQL fields, statements of the database, calls to others, errors and Node itself, and serves them on a port of their own.
- Added: `counter`, `gauge`, `histogram` and `sharedMetrics`, declarations with closed labels, and the port `Monitor` that records them.
- Added: `./jobs` and `./bus`, the ports by which a queue and an event bus say how they stand.
- Added: errors to a tracker that takes the Sentry protocol, each once and without anything of a person but the internal account id; traces over OTLP, off until an address is set.
- Added: `./browser` and `./next` for a front end, `./testing` for specs.
- App follow-up: none.
