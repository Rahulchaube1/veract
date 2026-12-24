# Veract for VS Code, Cursor, Windsurf & Open VSX

Official IDE extension for **[veract](https://github.com/Rahulchaube1/veract)** — the 4.85 KB Zero-VDOM reactive UI library with Rattle-inspired contracts and 16 ms deterministic verification.

## Features

- **Real-Time AI-Safety Diagnostics:**
  - Warns immediately if React hooks (`useState`, `useEffect`, `useMemo`, `useCallback`, `useRef`) are accidentally used in a `veract` file.
  - Statically detects unconditional self-mutating `effect()` infinite loops before runtime.
  - Hints when `createStore` actions omit `requires` / `ensures` Rattle contracts.
- **8 Built-in Snippets:** `vsig`, `vcomp`, `veff`, `vstore`, `vverify`, `vres`, `vfor`, `vshow`.
- **Command Palette Integration:**
  - `Veract: Insert Verified Store (Rattle Contracts)`
  - `Veract: Run Contract Verifier & Tests`
  - `Veract: Run React 19 Head-to-Head Benchmarks`
  - `Veract: Open Live Interactive Playground`

## Links

- Live Playground: https://veract-xi.vercel.app
- GitHub Repository: https://github.com/Rahulchaube1/veract
