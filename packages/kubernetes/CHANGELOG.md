# Changelog

Versioned history starts at beta; earlier history is in git.

## 0.3.0 - 2026-12-26

- A kubeconfig that skips TLS verification is refused in every form; `pods:exec/<pod>` grants `list` on that pod alone.
- A broken `stdin` fails `exec` with `KUBERNETES_STDIN_FAILED`; a socket that cannot be opened keeps nothing of its event (the URL holds the arguments).
- **Breaking**: Node 22.19 or newer (`@kubernetes/client-node` 2.0.3 dropped Node 18 and 20). `JobSpec` is a union of `name` and `namePrefix`; `run` answers `created` as well.
- `KubernetesClusters` (`open` / `createKubernetesClusters`): a connection per use, from a kubeconfig file or text (inline credentials only), through a caller's tunnel.
- `run` under a fixed name follows the standing Job, refuses or replaces a failed one, refuses another spec; `follow`; `wait` rides out a lost connection; volumes of an existing claim and `fsGroup`.
- `KubernetesWorkloads.waitReady`, `scale`, `images`, DaemonSets. `KubernetesObjects` and `KubernetesPods` (`list`, `exec`, `follow`), with `rbacFor` capabilities for each.

## 0.2.1 - 2026-12-17

- Require `@starci/common@1.0.4`.

## 0.2.0 - 2026-12-17

- `KubernetesJobs.watch(options, handler)`: a watch of the package's Jobs (list then watch from the list's resource version, bookmarks, reconnect with capped and jittered backoff, re-list and diff on 410 Gone) delivering `added`, `changed`, `finished` (once per Job per watch) and `removed`, with per-Job ordered handler calls, `onError`, `state()` and an idempotent `stop()`; the module stops every watch on destroy.
- `wait` watches the one Job and falls back to polling when no stream can be had; a Job deleted while waiting rejects with `KUBERNETES_NOT_FOUND`.
- `JobStatus.uid`, the code `KUBERNETES_HANDLER_FAILED`, the options `timer` and `random`, and the RBAC capability `jobs:watch` (Jobs `get`, `list`, `watch` without pods).

## 0.1.0 - 2026-12-17

- Kubernetes for a StarCi back end: a NestJS module over @kubernetes/client-node 1.4.0 that runs one-off Jobs with secure defaults, writes Secret keys, restarts workloads, and returns least-privilege RBAC.
