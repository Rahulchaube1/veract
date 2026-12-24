# `veract` Viral Launch Kit

Ready-to-post announcements for every major developer community, pre-filled with the live playground (`https://veract-xi.vercel.app`) and GitHub repository (`https://github.com/Rahulchaube1/veract`).

---

## 1. Hacker News — Show HN

**Title:**
`Show HN: Veract – 4.8 KB Zero-VDOM UI library with Rattle-style contracts & 16ms verifier`

**Text:**
Hi HN,

I built **veract** (zero runtime dependencies, strict TypeScript) after noticing two converging trends this month:

1. AI coding agents constantly hit the same React footguns — stale closures, missing `useEffect` deps, infinite re-render loops, Rules-of-Hooks crashes, and un-cancelled fetch race conditions — while React 19 still ships 67 KB gzipped and diffs Virtual DOM trees.
2. Anthropic's newly released Rattle language showed a compelling pattern for AI-written code: humans review compact `requires`/`ensures` contracts while a deterministic checker verifies the implementation. But Rattle is an x86-64 Linux systems language with multi-hour builds — it can't touch browser UIs.

So I built `veract` to combine:
- **Zero-VDOM push-pull fine-grained reactivity** (4.85 KB gzipped core, 1.00 KB SSR, 1.48M diamond updates/sec, 1,138x faster single-row updates vs React.memo in our Node/happy-dom benchmark, 24.5x faster keyed LIS swaps, 12.6x faster SSR `renderToString`).
- **Rattle-inspired contracts in TypeScript**: `createStore` enforces signal invariants, cross-signal global invariants, `requires`, and `ensures` inside atomic batches with zero-glitch rollback.
- **16 ms deterministic model checker (`verifyStore`)**: fuzzes 2,000 seeded action sequences and automatically delta-shrinks failing bugs down to a minimal 1–3 step counterexample trace.
- **AI-safe defaults**: deterministic `InfiniteLoopError` cycle guard, `createResource` with automatic `AbortController` cancellation, zero hook rules, zero dependency arrays.

Live interactive playground & benchmarks: https://veract-xi.vercel.app
GitHub (MIT): https://github.com/Rahulchaube1/veract

Would love feedback on the reactivity engine, contract rollback semantics, and benchmark methodology!

---

## 2. X / Twitter Launch Thread

**Tweet 1 (Hook + `assets/og-banner.png`):**
I combined the fastest ideas from Zero-VDOM Signals and Anthropic's Rattle into a brand new 4.85 KB TypeScript UI library built for humans & AI agents.

Meet **veract** — faster, lighter, and contract-verified.

Head-to-head vs React 19.3.1:
• 13.9× smaller gzip core (4.85 KB vs 67.34 KB)
• 1,138× faster single-row updates vs React.memo
• 24.5× faster keyed row swaps (LIS)
• 12.6× faster SSR renderToString (1.00 KB gzip)
• 16 ms deterministic contract verifier

Live Playground: https://veract-xi.vercel.app
GitHub: https://github.com/Rahulchaube1/veract

🧵 Why we built it & how it kills AI-generated React bugs:

**Tweet 2 (The Problem):**
AI agents write a massive chunk of UI code now — and React's mental model trips them up constantly:
- Stale closures in callbacks
- Missing `useEffect` deps
- Infinite render loops freezing tabs
- Un-cancelled async fetch races
- Corrupted multi-field state with zero rollback

**Tweet 3 (The Rattle Insight):**
Anthropic's Rattle proved a huge idea: humans shouldn't audit 2,000 lines of AI code — humans should audit short `requires`/`ensures` specs while a checker verifies behavior.

`veract` brings that directly to TypeScript UIs in 16 ms (not 4-hour x86 builds).

**Tweet 4 (Atomic Rollback + Shrinker):**
Every action in `veract`'s `createStore` runs inside an atomic reactive batch.
If an invariant or `ensures` postcondition fails, ALL signal mutations roll back BEFORE a single UI effect flushes.

And `verifyStore()` catches subtle state bugs and delta-shrinks them to a 2-step repro!

**Tweet 5 (CTA):**
Zero runtime dependencies. Strict TypeScript. MIT licensed.
Try the live interactive contract verifier & benchmark explorer right in your browser:
https://veract-xi.vercel.app

Star & contribute on GitHub: https://github.com/Rahulchaube1/veract

---

## 3. Reddit (`r/javascript`, `r/typescript`, `r/webdev`, `r/reactjs`)

**Title:**
`I built Veract: a 4.85 KB Zero-VDOM TypeScript UI library with Rattle-inspired contracts, atomic rollback, and a 16ms model verifier (benchmarked vs React 19.3.1)`

**Body:**
Include the benchmark table from `README.md`, explain the push-pull linked-list signal graph + LIS keyed `For` + `createStore` atomic rollback + `verifyStore` counterexample shrinker, and link both `https://veract-xi.vercel.app` and `https://github.com/Rahulchaube1/veract`.

---

## 4. Dev.to Deep-Dive Article (PUBLISHED LIVE!)

https://dev.to/rahul_chaube_/why-ai-agents-keep-breaking-react-and-how-i-built-a-485-kb-contract-verified-ui-library-veract-356d

---

## 5. GitHub Awesome Lists (Ready-to-Submit PR Line)

Use this exact markdown entry when submitting PRs to curated GitHub Awesome Lists (`dzharii/awesome-typescript`, `sorrycc/awesome-javascript`, `sindresorhus/awesome-nodejs`, `enaqx/awesome-react` alternatives section):

```markdown
- [veract](https://github.com/Rahulchaube1/veract) - Zero-VDOM fine-grained reactive UI library (4.85 KB gzip) with Rattle-inspired `requires`/`ensures` contracts, atomic rollback, and a 16 ms deterministic verifier.
```
