import { createStore, verifyStore } from '../src/index.js';

/**
 * Runnable Rattle-inspired verified shopping cart example.
 * Run with: npx tsx examples/verified-cart.ts (or after npm run build)
 */
const createCart = () =>
  createStore({
    name: 'VerifiedCart',
    state: {
      items: { initial: [] as Array<{ id: string; price: number; qty: number }> },
      discountPct: { initial: 0, invariant: (d: number) => d >= 0 && d <= 50 }
    },
    invariants: [
      { name: 'positive-items', check: (s) => s.items.every((i) => i.qty > 0 && i.price > 0) },
      { name: 'unique-skus', check: (s) => new Set(s.items.map((i) => i.id)).size === s.items.length }
    ],
    derived: {
      subtotal: (s) => s.items().reduce((acc, i) => acc + i.price * i.qty, 0),
      total: (s) => {
        const sub = s.items().reduce((acc, i) => acc + i.price * i.qty, 0);
        return Math.round(sub * (1 - s.discountPct() / 100));
      }
    },
    actions: {
      add: {
        requires: (_s, input: { id: string; price: number }) => input.price > 0,
        ensures: ({ after, input }) => after.items.some((i) => i.id === input.id),
        run: (s, input: { id: string; price: number }) => {
          s.items.update((list) => {
            const idx = list.findIndex((i) => i.id === input.id);
            if (idx >= 0) {
              const copy = list.slice();
              copy[idx] = { ...copy[idx]!, qty: copy[idx]!.qty + 1 };
              return copy;
            }
            return [...list, { id: input.id, price: input.price, qty: 1 }];
          });
        }
      },
      setDiscount: {
        requires: (_s, pct: number) => pct >= 0 && pct <= 50,
        ensures: ({ after, input }) => after.discountPct === input,
        run: (s, pct: number) => s.discountPct.set(pct)
      }
    }
  });

const report = verifyStore({
  create: createCart,
  trials: 40,
  stepsPerTrial: 50,
  seed: 2026,
  generators: {
    add: (rng) => ({ id: rng.pick(['apple', 'book', 'keyboard', 'coffee']), price: rng.int(1, 300) }),
    setDiscount: (rng) => rng.int(-10, 60)
  },
  oracle: (store) => store.derived.total() <= store.derived.subtotal()
});

console.log('Verification report:', report);
