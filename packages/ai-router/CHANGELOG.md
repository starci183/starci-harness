# Changelog

Versioned history starts at beta; earlier history is in git.

## 0.10.5 - 2026-12-24

- Changed: the messages and comments name the truth that answers, `contexts/<folder>/<question>.yaml`. App follow-up: none.
- Lint only: one condition of the pool is written as an optional chain. What it does is unchanged.

## 0.10.4 - 2026-12-17

- Require `@starci/common@1.0.4`.

## 0.10.3 - 2026-12-16

- Align workspace toolchain pins (`eslint@10.17.0`) for release.

## 0.10.2 - 2026-11-25

- The router for chat and embeddings calls across providers, behind one virtual key (gateway, NestJS module, LangChain clients, createRouter).
