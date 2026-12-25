<p align="center">
  <a href="https://github.com/Rahulchaube1/veract">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="./assets/banner.svg" />
      <source media="(prefers-color-scheme: light)" srcset="./assets/banner.svg" />
      <img alt="veract — Zero-VDOM Fine-Grained UI + Rattle Contracts" src="./assets/banner.svg" width="100%" />
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://github.com/Rahulchaube1/veract">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="./assets/logo-dark.svg" />
      <source media="(prefers-color-scheme: light)" srcset="./assets/logo.svg" />
      <img alt="veract official logo" src="./assets/logo.svg" width="96" />
    </picture>
  </a>
</p>

<h1 align="center">veract</h1>

<p align="center">
  <strong>Zero-VDOM fine-grained reactive UI library with Rattle-inspired contracts, atomic rollback, and deterministic verification.</strong><br/>
  Built for humans &amp; AI coding agents. Zero runtime dependencies. Strict TypeScript.
</p>

<p align="center">
  <a href="https://veract-xi.vercel.app"><img src="https://img.shields.io/badge/Live_Playground-veract--xi.vercel.app-0ea5e9?style=flat-square" alt="Live Playground" /></a>
  <a href="https://github.com/Rahulchaube1/veract/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Rahulchaube1/veract/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status" /></a>
  <img src="https://img.shields.io/badge/core_gzip-4.85_KB-38bdf8?style=flat-square" alt="4.85 KB gzipped" />
  <img src="https://img.shields.io/badge/SSR_gzip-1.00_KB-34d399?style=flat-square" alt="1.00 KB SSR gzipped" />
  <img src="https://img.shields.io/badge/dependencies-0-818cf8?style=flat-square" alt="Zero Dependencies" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-f59e0b?style=flat-square" alt="MIT License" /></a>
</p>

<p align="center">
  <a href="https://veract-xi.vercel.app"><strong>🚀 Try the Live Interactive Playground &amp; Verifier →</strong></a>
  &nbsp;&nbsp;|&nbsp;&nbsp;
  <a href="https://rahulchaube1.github.io/veract/examples/"><strong>🎮 Play 11 Live Pure-veract Examples →</strong></a>
</p>

---

## Why `veract` Exists

Frontend engineering in 2026 faces **two simultaneous bottlenecks**:

1. **The Virtual DOM & AI-Generated React Bug Crisis**
   - Even with React 19 and the React Compiler, React ships **67.34 KB gzipped** (`react` + `react-dom`) and still relies on coarse-grained component re-execution + Fiber tree diffing.
   - Worse, React's mental model is a minefield for AI coding agents: **stale closures**, **missing `useEffect` dependency arrays**, **infinite re-render loops**, **Rules-of-Hooks crashes**, and **un-cancelled async fetch race conditions**.
2. **The Verification Gap (Inspired by Anthropic's Rattle)**
   - In December 2026, Anthropic's **Rattle** demonstrated a breakthrough workflow for AI-authored software: *let AI write the implementation, while humans audit compact `requires` / `ensures` contracts and a deterministic checker verifies compliance automatically.*
   - Rattle targets x86-64 Linux systems binaries with multi-hour formal proof builds — it **cannot build web UIs or verify TypeScript**.

**`veract` brings both revolutions together in TypeScript:**
- **Zero-VDOM Push-Pull Reactivity:** Components execute **once**. Signal updates patch `Text.nodeValue` and DOM attributes directly in **O(1)** — up to **4,648× faster** than unmemoized React 19 and **1,138× faster** than `React.memo`.
- **Rattle-Inspired Contracts (`invariant`, `requires`, `ensures`):** Actions execute inside an **atomic reactive transaction** with zero-glitch rollback if any contract fails.
- **16 ms Deterministic Model Verifier:** [`verifyStore`](./src/verify.ts) fuzzes thousands of seeded action sequences, proves invariants & postconditions, and **automatically shrinks failing bugs to a minimal 1–3 step counterexample**.
- **AI-Safe by Construction:** Built-in `InfiniteLoopError` cycle protection, `ReactiveCycleError` detection, zero dependency arrays, zero hook ordering rules, and [`createResource`](./src/resource.ts) with automatic `AbortController` race cancellation.

---

## Measured Benchmarks vs React 19.3.1

Reproducible locally with `npm run bench` (Node v22.23.5, `NODE_ENV=production`, React 19.3.1, `happy-dom`, `esbuild` minified + gzip level 9):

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
| **25 single-row updates in 1,000-row table** (vs React standard) | 182.05 ms | **0.039 ms** | **4,647.6× faster** |
| **25 single-row updates in 1,000-row table** (vs `React.memo`) | 44.57 ms | **0.039 ms** | **1,137.9× faster** |
| **Partial update** (every 10th row in 1,000 rows) | 3.28 ms | **0.12 ms** | **27.9× faster** |
| **Swap 2 rows in 1,000-row table** (LIS keyed reconciler) | 25.21 ms | **1.03 ms** | **24.5× faster** |
| **SSR `renderToString`** (1,000 rows) | 11.90 ms | **0.95 ms** | **12.6× faster** |
| **SSR vs `renderToStaticMarkup`** (1,000 rows) | 10.74 ms | **0.95 ms** | **11.3× faster** |
| **4-Node Diamond Reactive Graph** (100,000 updates) | — | **67.60 ms** | **1.48M ops/sec** |
| **Contract Model Verifier** (2,000 randomized steps) | — | **16.03 ms** | **Auto-shrinking** |

---

## Installation & Live CDNs

```bash
# Direct from GitHub (works now!)
npm install github:Rahulchaube1/veract

# GitHub Packages (published @rahulchaube1/veract@1.0.0)
npm install @rahulchaube1/veract --registry=https://npm.pkg.github.com

# Zero-build Browser ESM via jsDelivr Global CDN (works now!)
# https://cdn.jsdelivr.net/gh/Rahulchaube1/veract@v1.0.0/site/veract.js

# Zero-build Browser ESM via esm.sh Global CDN (works now!)
# https://esm.sh/gh/Rahulchaube1/veract@v1.0.0/site/veract.js
```

```html
<!-- Drop directly into any HTML page with zero bundler -->
<script type="module">
  import { signal, h, mount } from 'https://cdn.jsdelivr.net/gh/Rahulchaube1/veract@v1.0.0/site/veract.js';
  const count = signal(0);
  mount(() => h('button', { onClick: () => count.update((n) => n + 1) }, 'Count: ', count), document.body);
</script>
```

- **Live Playground (Vercel):** https://veract-xi.vercel.app
- **Live Playground Mirror (GitHub Pages):** https://rahulchaube1.github.io/veract/
- **11 Live Interactive Examples (Pure `veract`):** https://rahulchaube1.github.io/veract/examples/ ([Catalog](./examples/README.md) · [Vercel Mirror](https://veract-xi.vercel.app/examples/))
- **Open in StackBlitz:** https://stackblitz.com/github/Rahulchaube1/veract
- **Open in CodeSandbox:** https://codesandbox.io/p/github/Rahulchaube1/veract
- **GitHub Packages:** https://github.com/Rahulchaube1/veract/packages
- **Deep-Dive Launch Article (Dev.to):** https://dev.to/rahul_chaube_/why-ai-agents-keep-breaking-react-and-how-i-built-a-485-kb-contract-verified-ui-library-veract-356d

### Install as an AI Coding Agent Skill (`skills.sh` — 70+ AI Agents)

Works with Antigravity, Claude Code, Cursor, Windsurf, Copilot, Codex, and all Agent Skills-compatible tools ([`skills/veract/SKILL.md`](./skills/veract/SKILL.md)):

```bash
npx skills add Rahulchaube1/veract
```

### Official VS Code, Cursor, Windsurf & Open VSX Extension

Real-time AI-safety diagnostics (flags accidental React hooks, static infinite `effect()` loops, and missing Rattle contracts), 8 snippets (`vstore`, `vsig`, `vverify`, `vres`, `vfor`, `vshow`), and 1-click verifier/benchmark commands — packaged in [`extensions/veract-vscode/veract-vscode-1.0.0.vsix`](./extensions/veract-vscode/veract-vscode-1.0.0.vsix):

```bash
# Install locally in VS Code / Cursor / Windsurf / Antigravity
code --install-extension extensions/veract-vscode/veract-vscode-1.0.0.vsix
```

For TSX/JSX support in `tsconfig.json`:
```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "veractjs"
  }
}
```

---

## Side-by-Side: Why AI Agents & Humans Write Fewer Bugs in `veract`

### 1. Zero Stale Closures, Zero Dependency Arrays, Zero Re-Renders

```ts
import { signal, computed, h, mount } from 'veractjs';

function Counter() {
  const count = signal(0);
  const doubled = computed(() => count() * 2);

  // This function runs ONCE. Clicking only updates the two Text nodes in O(1).
  return h(
    'div',
    { class: 'counter' },
    h('p', null, 'Count: ', () => count(), ' | Doubled: ', () => doubled()),
    h('button', { onClick: () => count.update((n) => n + 1) }, 'Increment')
  );
}

mount(() => h(Counter, null), document.getElementById('app'));
```

### 2. Rattle-Inspired Verified Stores with Atomic Rollback

Humans audit the short `invariant` / `requires` / `ensures` spec; `veract` guarantees no action can ever corrupt state or emit a broken UI frame:

```ts
import { createStore, verifyStore } from 'veractjs';

const createWallet = () =>
  createStore({
    name: 'Wallet',
    state: {
      checking: { initial: 100, invariant: (v: number) => v >= 0 },
      savings: { initial: 200, invariant: (v: number) => v >= 0 }
    },
    invariants: [
      {
        name: 'conservation-of-money',
        check: (s) => s.checking + s.savings === 300
      }
    ],
    derived: {
      total: (s) => s.checking() + s.savings()
    },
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

// Deterministic seeded verification in CI or AI agent loops (~16 ms for 2,000 steps!)
const report = verifyStore({
  create: createWallet,
  trials: 40,
  stepsPerTrial: 50,
  seed: 2026,
  generators: {
    transfer: (rng) => rng.int(-50, 200)
  }
});

console.log(report.passed); // true — or a delta-shrunk minimal counterexample trace!
```

### 3. Race-Condition-Proof Async Fetching (`createResource`)

No more un-cancelled `useEffect` fetch races:

```ts
import { signal, createResource, Switch, Match, h } from 'veractjs';

const query = signal('veract');

// Automatically aborts previous AbortSignal and drops late stale promises!
const results = createResource(
  () => query(),
  async (q, { signal: abortSignal }) => {
    const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: abortSignal });
    return res.json();
  }
);

const View = () =>
  Switch({
    children: [
      Match({ when: () => results.status() === 'loading', children: h('p', null, 'Loading...') }),
      Match({ when: () => results.status() === 'error', children: h('p', null, 'Request failed') }),
      Match({ when: () => results.data(), children: (data) => h('pre', null, JSON.stringify(data)) })
    ]
  });
```

### 4. Built-in Infinite Loop Protection

```ts
import { signal, effect } from 'veractjs';

const count = signal(0);
// Throws structured InfiniteLoopError instead of freezing the browser tab!
effect(() => count.set(count() + 1), { name: 'badEffect' });
```

### 5. Keyed LIS Lists (`For`) & Zero-DOM SSR (`veractjs/ssr`)

```ts
import { For, h, signal } from 'veractjs';
import { renderToString, ssrH } from 'veractjs/ssr';

// Client: Longest Increasing Subsequence minimal DOM moves
const items = signal([{ id: 1, title: 'Ship fast' }]);
const list = For({
  each: () => items(),
  key: (item) => item.id,
  children: (item) => h('li', null, () => item().title)
});

// Server: 1.00 KB gzipped, XSS-escaped, 12.6x faster than React 19 renderToString
const html = renderToString(ssrH('h1', { class: 'hero' }, 'Hello <veract>'));
// '<h1 class="hero">Hello &lt;veract&gt;</h1>'
```

---

## Core API Overview

| Module | Exports | Purpose |
|---|---|---|
| **Reactivity** | `signal`, `computed`, `effect`, `batch`, `untrack`, `createRoot`, `onCleanup`, `catchError`, `configureVerification` | Glitch-free push-pull fine-grained reactivity with cycle & infinite-loop guards |
| **Contracts** | `createStore`, `contract` | Rattle-style `invariant`, `requires`, `ensures`, atomic rollback, `snapshot`/`restore`, `describe()` |
| **Verifier** | `verifyStore`, `verifyFunction`, `createRng` | Deterministic seeded model checker with automatic delta-debugging counterexample shrinking |
| **DOM** | `h`, `Fragment`, `mount`, `Show`, `Switch`, `Match`, `For`, `ErrorBoundary`, `template`, `bindText` | Zero-VDOM direct-DOM renderer with LIS keyed list reconciliation |
| **Async** | `createResource` | `AbortController`-backed race-condition-proof async data primitive |
| **SSR** | `renderToString`, `ssrH`, `ssrFragment`, `escapeHtml` | Zero-DOM 1 KB SSR engine with fast charCode XSS escaping |

---

## Brand Assets

Official vector SVG and raster brand marks live in [`./assets/`](./assets/):
- [`assets/logo.svg`](./assets/logo.svg) — Official light-mode mark
- [`assets/logo-dark.svg`](./assets/logo-dark.svg) — Official dark-mode mark
- [`assets/logo-icon.svg`](./assets/logo-icon.svg) — App icon / favicon
- [`assets/banner.svg`](./assets/banner.svg) & [`assets/og-banner.png`](./assets/og-banner.png) — Social / OpenGraph hero banner

---

## Development & Contributing

```bash
git clone https://github.com/Rahulchaube1/veract.git
cd veract
npm install
npm run typecheck
npm run build
npm test
npm run bench
```

See [CONTRIBUTING.md](./CONTRIBUTING.md) and [CHANGELOG.md](./CHANGELOG.md).

## License

MIT © 2026 [Rahul Chaube](https://github.com/Rahulchaube1)
