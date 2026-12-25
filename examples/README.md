# Live Interactive `veract` Examples (11 Pure `veract` Apps)

Every example in [`site/examples/`](../site/examples/) is built **100% strictly with `veract`** — zero React, zero Tailwind, zero external CDNs, and zero runtime dependencies.

- **Browse All Live (GitHub Pages):** https://rahulchaube1.github.io/veract/examples/
- **Browse All Live (Vercel):** https://veract-xi.vercel.app/examples/

| # | Example | Live Playable Link | `veract` Primitives Demonstrated |
|---|---|---|---|
| **00** | **Nokia 3310 Pixel Snake** | [Play Live →](https://rahulchaube1.github.io/veract/examples/00-nokia-3310-snake.html) | `createStore` invariants, O(1) cell `signal`s, `verifyStore()` on LCD |
| **01** | **Pixel Art & Sprite Studio** | [Open Live →](https://rahulchaube1.github.io/veract/examples/01-pixel-art-studio.html) | 256 O(1) cell signals, `snapshot()` / `restore()` Undo-Redo, SVG export |
| **02** | **Conway's Game of Life (CRT)** | [Open Live →](https://rahulchaube1.github.io/veract/examples/02-game-of-life.html) | `batch()`, 576 fine-grained signals, live DOM patch counter |
| **03** | **9999-in-1 Brick Game (Tetris)** | [Play Live →](https://rahulchaube1.github.io/veract/examples/03-tetris-brick-9999.html) | `createStore` piece-overlap invariants, `verifyStore()` |
| **04** | **Win95 Classic Minesweeper** | [Play Live →](https://rahulchaube1.github.io/veract/examples/04-minesweeper-verified.html) | `createStore` mine/flag budget invariants, flood fill, `verifyStore()` |
| **05** | **Keyed LIS Kanban Board** | [Open Live →](https://rahulchaube1.github.io/veract/examples/05-kanban-lis-board.html) | `For()` LIS keyed reconciler, WIP ≤ 3 atomic rollback |
| **06** | **Rattle Bank & Rollback Lab** | [Open Live →](https://rahulchaube1.github.io/veract/examples/06-bank-escrow-contracts.html) | Conservation-of-money invariant, atomic rollback & counterexample shrinking |
| **07** | **Race-Proof Async Search** | [Open Live →](https://rahulchaube1.github.io/veract/examples/07-async-search-resource.html) | `createResource()` + `AbortController`, `Switch` / `Match` |
| **08** | **Reactive Formula Spreadsheet** | [Open Live →](https://rahulchaube1.github.io/veract/examples/08-reactive-spreadsheet.html) | `computed()` DAG (`=SUM(A1:A3)`), `ReactiveCycleError` guard |
| **09** | **8-Bit Chiptune Sequencer** | [Open Live →](https://rahulchaube1.github.io/veract/examples/09-chip8-synth-sequencer.html) | Per-pad `signal`s, `effect()` + `onCleanup()` BPM clock |
| **10** | **SSR + `contract()` Studio** | [Open Live →](https://rahulchaube1.github.io/veract/examples/10-ssr-contract-studio.html) | `ssrH`, `renderToString`, `escapeHtml`, `contract()`, `verifyFunction()` |
