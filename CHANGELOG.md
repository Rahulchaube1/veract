# Changelog

All notable changes to **`veract`** are documented in this file.

## [1.0.0] - 2026-12-24

### Added
- **Push-Pull Glitch-Free Reactive Core (`src/reactivity.ts`):** Doubly-linked-list dependency tracking (`signal`, `computed`, `effect`, `batch`, `untrack`, `createRoot`, `onCleanup`, `catchError`), diamond glitch-freedom (1.48M ops/sec), and deterministic `InfiniteLoopError` / `ReactiveCycleError` protection.
- **Rattle-Inspired Contract Engine (`src/contracts.ts`):** `createStore` and `contract` with field invariants, global cross-signal invariants, `requires` preconditions, `ensures` postconditions, zero-glitch atomic rollback inside reactive batches, `snapshot()`/`restore()`, and `describe()` specification manifests.
- **Deterministic Model Checker (`src/verify.ts`):** `verifyStore` and `verifyFunction` with seeded PRNG (`createRng`) and automatic delta-debugging counterexample shrinking.
- **Zero-VDOM Direct-DOM Renderer (`src/dom.ts`, `src/jsx-runtime.ts`):** `h`, `Fragment`, `mount`, `Show`, `Switch`/`Match`, LIS keyed `For` list reconciler, `ErrorBoundary`, `template()`, `bindText()`, and automatic JSX runtime.
- **Race-Condition-Proof Async Primitive (`src/resource.ts`):** `createResource` with automatic `AbortController` cancellation and monotonic request-ID stale-response dropping.
- **Zero-DOM SSR (`src/ssr.ts`):** 1.00 KB gzipped `renderToString` engine (12.6× faster than React 19 `renderToString`) with charCode fast-path XSS escaping.
- **Official Brand Assets (`assets/`):** Vector SVG logos (`logo.svg`, `logo-dark.svg`, `logo-icon.svg`, `banner.svg`) and raster OpenGraph assets.
- **React 19.3.1 Head-to-Head Benchmark Suite (`benchmarks/bench.mjs`)** and 22 Vitest tests.
