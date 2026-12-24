# Contributing to `veract`

Thank you for helping make **`veract`** faster, lighter, and safer for both humans and AI coding agents!

## Quick Setup

```bash
git clone https://github.com/Rahulchaube1/veract.git
cd veract
npm install
npm run typecheck
npm test
npm run bench
```

## Engineering Standards

1. **Zero runtime dependencies:** `dependencies` in `package.json` must remain empty.
2. **Strict TypeScript:** `npm run typecheck` must pass with zero warnings or errors.
3. **Glitch-free & leak-free:** Every reactive primitive must clean up inside `createRoot` and preserve diamond glitch-freedom.
4. **Contract-verified changes:** New state or verification features should include Vitest coverage under `tests/` and pass `npm run bench` without regressing core metrics.

## Pull Request Checklist

- [ ] `npm run typecheck` passes
- [ ] `npm run build` passes and bundle size stays lean
- [ ] `npm test` passes (100% green)
- [ ] New public APIs are documented in `README.md`
