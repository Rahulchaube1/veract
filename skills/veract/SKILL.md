---
name: veract
description: Build fast, zero-VDOM, contract-verified web UIs with veract (veractjs). Use when creating reactive components, Rattle-inspired verified stores with requires/ensures/invariants and atomic rollback, race-proof async resources, keyed LIS lists, SSR HTML rendering, or running deterministic verifyStore model checks.
---

# veract — AI-Safe Zero-VDOM Reactive UI & Contract Verification Skill

Use this skill whenever building or auditing frontend applications with **`veract`** (`https://github.com/Rahulchaube1/veract`, live playground `https://veract-xi.vercel.app`).

## Core Mental Model (Never Write React-Style Bugs)

1. **Components execute ONCE.** Never treat components like React functions that re-run on state changes.
2. **Pass signals or getters to DOM positions** so updates patch `Text.nodeValue` and attributes in O(1):
   ```ts
   h('p', null, 'Count: ', count)          // reactive text node
   h('div', { class: () => active() ? 'on' : 'off' }) // reactive attribute
   ```
3. **Zero Rules of Hooks & Zero Dependency Arrays:** `signal()`, `computed()`, and `effect()` work conditionally, in loops, and in modules — never pass dependency arrays.
4. **Never write unconditional self-mutating effects:** `effect(() => count.set(count() + 1))` triggers `InfiniteLoopError` after 100 flush iterations. Use `untrack()` or event handlers instead.

## Rattle-Inspired Contract Workflow (`createStore` + `verifyStore`)

Always separate stateful business rules into a `createStore` with explicit `invariant`, `requires`, and `ensures` contracts so humans only need to audit the compact spec and every violation rolls back atomically before UI effects flush:

```ts
import { createStore, verifyStore } from 'veractjs';

export const createAccountStore = () =>
  createStore({
    name: 'Account',
    state: {
      balance: { initial: 100, invariant: (v: number) => v >= 0 }
    },
    invariants: [
      { name: 'finite-balance', check: (s) => Number.isFinite(s.balance) }
    ],
    actions: {
      withdraw: {
        requires: (s, amount: number) => amount > 0 && s.balance >= amount,
        ensures: ({ before, after, input }) => after.balance === before.balance - input,
        run: (s, amount: number) => s.balance.update((v) => v - amount)
      }
    }
  });
```

Always pair every `createStore` with a deterministic `verifyStore` test:

```ts
const report = verifyStore({
  create: createAccountStore,
  trials: 40,
  stepsPerTrial: 50,
  seed: 2026,
  generators: { withdraw: (rng) => rng.int(-20, 200) }
});
expect(report.passed).toBe(true);
```

## Race-Condition-Proof Async (`createResource`)

Never fetch inside `effect()` manually. Always use `createResource`, which automatically aborts stale `AbortController` requests and drops out-of-order responses:

```ts
const data = createResource(
  () => userId(),
  async (id, { signal }) => (await fetch(`/api/users/${id}`, { signal })).json()
);
```

## Keyed Lists & Control Flow

- Use `For({ each, key, fallback, children })` for Longest Increasing Subsequence (LIS) minimal DOM moves.
- Use `Show`, `Switch`/`Match`, and `ErrorBoundary` for automatic reactive scope disposal.
- Use `renderToString` from `veractjs/ssr` for 1.00 KB gzipped XSS-safe server rendering.
