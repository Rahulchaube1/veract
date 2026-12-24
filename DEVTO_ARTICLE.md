---
title: "Why AI Agents Keep Breaking React — And How I Built a 4.85 KB Contract-Verified UI Library (veract) Inspired by Rattle"
published: true
tags: javascript, typescript, react, webdev
cover_image: https://veract-xi.vercel.app/og-banner.png
description: "Introducing veract v1.0.0: a 4.85 KB zero-VDOM fine-grained reactive UI library with Rattle-inspired contracts, zero-glitch atomic rollback, and a 16ms deterministic verifier."
---

Frontend engineering in 2026 is colliding with two massive shifts:

1. **AI coding agents now write a huge share of frontend UI code** — and React's mental model is a minefield for them. Even with React 19 and the React Compiler, LLMs routinely ship stale closures, missing `useEffect` dependencies, infinite re-render loops that freeze browser tabs, Rules-of-Hooks crashes, and un-cancelled `fetch` race conditions — all while shipping **67.34 KB gzipped** of runtime.
2. **Anthropic's Rattle (Dec 2026)** introduced a compelling workflow for AI-authored software: *let AI write the implementation, while humans audit compact `requires` / `ensures` contracts and a deterministic checker verifies compliance automatically.* The catch? Rattle is a Rust-like x86-64 Linux systems language with multi-hour formal proof builds — it cannot build browser UIs or verify TypeScript.

So I built **[veract](https://github.com/Rahulchaube1/veract)** — a zero-dependency, strict TypeScript UI library that fuses **Zero-VDOM push-pull fine-grained reactivity** with **Rattle-inspired contracts, atomic rollback, and a 16 ms deterministic model verifier**.

> **Try it live right inside your browser (zero install):**
> - Live Interactive Playground & Verifier (Vercel): **https://veract-xi.vercel.app**
> - Live Mirror (GitHub Pages): **https://rahulchaube1.github.io/veract/**
> - GitHub Repository (MIT): **https://github.com/Rahulchaube1/veract**

---

## Real Head-to-Head Benchmarks vs React 19.3.1

Every number below is reproducible locally via `npm run bench` (Node v22.23.5, `NODE_ENV=production`, React 19.3.1, `happy-dom`, `esbuild` minified + gzip level 9):

### Bundle Size

| Package | Minified | Gzipped (lvl 9) | vs React 19 |
|---|---:|---:|---:|
| **`veract` Core** (`reactivity + dom`) | **12.73 KB** | **4.85 KB** | **13.9× smaller** |
| **`veract` Full** (core + contracts + verifier + async resource) | **22.43 KB** | **8.07 KB** | **8.3× smaller** |
| **`veract/ssr`** | **2.20 KB** | **1.00 KB** | **64.1× smaller** |
| React 19.3.1 (`react` + `react-dom/client`) | 217.69 KB | 67.34 KB | baseline |
| React 19.3.1 SSR (`react-dom/server`) | 211.74 KB | 64.08 KB | baseline |

### Runtime & SSR Performance (median ms — lower is faster)

| Benchmark | React 19.3.1 | `veract` | Speedup |
|---|---:|---:|---:|
| **25 single-row updates in 1,000-row table** (vs standard React) | 182.05 ms | **0.039 ms** | **4,647.6× faster** |
| **25 single-row updates in 1,000-row table** (vs `React.memo`) | 44.57 ms | **0.039 ms** | **1,137.9× faster** |
| **Partial update** (every 10th row in 1,000 rows) | 3.28 ms | **0.12 ms** | **27.9× faster** |
| **Swap 2 rows in 1,000-row table** (LIS keyed reconciler) | 25.21 ms | **1.03 ms** | **24.5× faster** |
| **SSR `renderToString`** (1,000 rows) | 11.90 ms | **0.95 ms** | **12.6× faster** |
| **4-Node Diamond Reactive Graph** (100,000 updates) | — | **67.60 ms** | **1.48M ops/sec** |
| **Contract Model Verifier** (2,000 randomized steps) | — | **16.03 ms** | **Auto-shrinking** |

*(Honest tradeoff note: cold initial creation of 1,000 rows in JS-emulated `happy-dom` is at ~1.0× parity with React 19 because `veract` wires per-row fine-grained reactive bindings upfront so every future update is O(1).)*

---

## How `veract` Eliminates the Top AI-Generated Frontend Bugs

### 1. Zero Virtual DOM, Zero Stale Closures, Zero Hook Rules
Components execute **once**. Reactive values flow through doubly-linked-list push-pull signals directly into `Text.nodeValue` and DOM attributes in O(1) — completely glitch-free across diamond graphs.

```ts
import { signal, computed, h, mount } from 'https://cdn.jsdelivr.net/gh/Rahulchaube1/veract@v1.0.0/site/veract.js';

function Counter() {
  const count = signal(0);
  const doubled = computed(() => count() * 2);

  return h(
    'div',
    null,
    h('p', null, 'Count: ', count, ' | Doubled: ', doubled),
    h('button', { onClick: () => count.update((n) => n + 1) }, 'Increment')
  );
}

mount(() => h(Counter, null), document.getElementById('app'));
```

### 2. Rattle-Inspired Verified Stores with Zero-Glitch Atomic Rollback
Instead of auditing 1,500 lines of entangled hooks, humans review compact `invariant`, `requires`, and `ensures` contracts. Every action executes inside an atomic reactive batch: if an invariant or postcondition fails, **all signal mutations roll back before a single UI effect flushes**.

```ts
import { createStore, verifyStore } from 'veractjs';

const createWallet = () =>
  createStore({
    name: 'Wallet',
    state: {
      checking: { initial: 100, invariant: (v: number) => v >= 0 },
      savings:  { initial: 200, invariant: (v: number) => v >= 0 }
    },
    invariants: [
      { name: 'conservation-of-money', check: (s) => s.checking + s.savings === 300 }
    ],
    actions: {
      transfer: {
        requires: (s, amount: number) => amount > 0 && s.checking >= amount,
        ensures: ({ before, after, input }) =>
          after.checking === before.checking - input &&
          after.savings === before.savings + input,
        run: (s, amount: number) => {
          s.checking.update((v) => v - amount);
          s.savings.update((v) => v + amount);
        }
      }
    }
  });
```

### 3. 16 ms Deterministic Model Verifier + Auto Counterexample Shrinker
`verifyStore()` fires thousands of seeded action sequences against your contracts, checks every invariant at every step, and uses **delta-debugging** to shrink any failing trace down to the shortest minimal reproduction (e.g., 2 steps):

```ts
const report = verifyStore({
  create: createWallet,
  trials: 40,
  stepsPerTrial: 50,
  seed: 2026,
  generators: { transfer: (rng) => rng.int(-50, 200) }
});
// { passed: true, actionsExecuted: 1685, preconditionsGuarded: 315, durationMs: 16.03 }
```

### 4. Built-in Infinite-Loop Protection & Race-Condition-Proof Async
- **Infinite Effect Guard:** Writing `effect(() => count.set(count() + 1))` throws a structured `InfiniteLoopError` with offending effect names instead of hanging the browser tab.
- **`createResource`:** Automatically creates and aborts an `AbortController` whenever source signals change or unmount, and drops stale late-resolving promises with monotonic request IDs.

---

## Try It Today (Zero Build Required!)

Drop `veract` straight into any HTML page via jsDelivr or esm.sh:

```html
<script type="module">
  import { signal, h, mount } from 'https://cdn.jsdelivr.net/gh/Rahulchaube1/veract@v1.0.0/site/veract.js';
  const count = signal(0);
  mount(() => h('button', { onClick: () => count.update((n) => n + 1) }, 'Clicked ', count, ' times'), document.body);
</script>
```

Or install directly from GitHub / GitHub Packages:
```bash
npm install github:Rahulchaube1/veract
```

Check out the live in-browser contract verifier & playground at **https://veract-xi.vercel.app**, and star or contribute on GitHub: **https://github.com/Rahulchaube1/veract**!
