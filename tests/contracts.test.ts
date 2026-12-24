import { describe, expect, it } from 'vitest';
import {
  ContractViolationError,
  configureVerification,
  contract,
  createStore,
  effect,
  signal,
  verifyFunction,
  verifyStore
} from '../src/index.js';

describe('Rattle-Inspired Contracts, Atomic Rollback & Model Verification', () => {
  it('enforces signal invariants on creation and updates without corrupting state', () => {
    const balance = signal(100, {
      name: 'balance',
      invariant: (v) => v >= 0 || 'Balance cannot be negative'
    });

    expect(balance()).toBe(100);
    expect(() => balance.set(-50)).toThrow(ContractViolationError);
    // Original valid state must remain intact
    expect(balance()).toBe(100);

    // Invalid initial value is also rejected immediately
    expect(() =>
      signal(-1, { name: 'age', invariant: (v) => v >= 0 })
    ).toThrow(ContractViolationError);
  });

  it('rolls back all signal mutations atomically when global invariant or ensures fails', () => {
    const wallet = createStore({
      name: 'Wallet',
      state: {
        checking: { initial: 100, invariant: (v: number) => v >= 0 },
        savings: { initial: 200, invariant: (v: number) => v >= 0 },
        totalBudget: { initial: 300 }
      },
      invariants: [
        {
          name: 'conservation-of-money',
          check: (s) =>
            s.checking + s.savings === s.totalBudget ||
            `Money leaked: ${s.checking} + ${s.savings} !== ${s.totalBudget}`
        }
      ],
      actions: {
        transfer: {
          requires: (s, amount: number) => amount > 0 && s.checking >= amount,
          ensures: ({ before, after, input }) =>
            after.checking === before.checking - input &&
            after.savings === before.savings + input,
          run: (state, amount: number) => {
            state.checking.update((c) => c - amount);
            state.savings.update((s) => s + amount);
          }
        },
        buggyTransferThatLeaksMoney: {
          run: (state, amount: number) => {
            state.checking.update((c) => c - amount);
            // AI forgot to add `amount` to savings!
            state.savings.update((s) => s + amount - 1);
          }
        }
      }
    });

    const observedTotals: number[] = [];
    const stop = effect(() => {
      observedTotals.push(wallet.state.checking() + wallet.state.savings());
    });

    expect(observedTotals).toEqual([300]);

    wallet.actions.transfer(40);
    expect(wallet.snapshot()).toEqual({ checking: 60, savings: 240, totalBudget: 300 });
    // Batched: effect ran once after transfer (saw 300, never an intermediate 260!)
    expect(observedTotals).toEqual([300, 300]);

    // Buggy action must throw INVARIANT_VIOLATION and roll back BEFORE flushing effects
    expect(() => wallet.actions.buggyTransferThatLeaksMoney(10)).toThrow(
      ContractViolationError
    );
    expect(wallet.snapshot()).toEqual({ checking: 60, savings: 240, totalBudget: 300 });
    // Effect NEVER observed the corrupted 299 total!
    expect(observedTotals.every((t) => t === 300)).toBe(true);

    // Precondition violation must throw CONTRACT_REQUIRES_FAILED before mutating anything
    expect(() => wallet.actions.transfer(999)).toThrow(ContractViolationError);
    expect(wallet.snapshot()).toEqual({ checking: 60, savings: 240, totalBudget: 300 });

    stop();
  });

  it('produces an inspectable specification manifest and supports snapshot/restore', () => {
    const counter = createStore({
      name: 'BoundedCounter',
      state: {
        value: { initial: 0, invariant: (v: number) => v >= 0 && v <= 10, description: '0..10' }
      },
      derived: {
        isMax: (s) => s.value() === 10
      },
      actions: {
        inc: {
          description: 'Increment by 1 while below 10',
          requires: (s) => s.value < 10,
          ensures: ({ before, after }) => after.value === before.value + 1,
          run: (s) => s.value.update((v) => v + 1)
        }
      }
    });

    const manifest = counter.describe();
    expect(manifest.name).toBe('BoundedCounter');
    expect(manifest.fields).toEqual([
      { name: 'value', description: '0..10', hasInvariant: true }
    ]);
    expect(manifest.derived).toEqual(['isMax']);
    expect(manifest.actions[0]).toEqual({
      name: 'inc',
      description: 'Increment by 1 while below 10',
      hasRequires: true,
      hasEnsures: true
    });

    counter.actions.inc();
    counter.actions.inc();
    const snap = counter.snapshot();
    expect(snap).toEqual({ value: 2 });

    counter.actions.inc();
    expect(counter.state.value()).toBe(3);

    counter.restore(snap);
    expect(counter.state.value()).toBe(2);
  });

  it('verifies a sound ShoppingCart store across 2,000 randomized steps via verifyStore', () => {
    interface CartItem {
      id: string;
      price: number;
      qty: number;
    }

    const createCart = () =>
      createStore({
        name: 'ShoppingCart',
        state: {
          items: { initial: [] as CartItem[] },
          discountPct: {
            initial: 0,
            invariant: (d: number) => d >= 0 && d <= 50
          }
        },
        invariants: [
          {
            name: 'all-quantities-positive',
            check: (s) => s.items.every((i) => i.qty > 0 && i.price > 0)
          },
          {
            name: 'unique-item-ids',
            check: (s) => new Set(s.items.map((i) => i.id)).size === s.items.length
          }
        ],
        derived: {
          subtotal: (s) => s.items().reduce((acc, i) => acc + i.price * i.qty, 0),
          total: (s) => {
            const sub = s.items().reduce((acc, i) => acc + i.price * i.qty, 0);
            return Math.round(sub * (1 - s.discountPct() / 100));
          }
        },
        actions: {
          addItem: {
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
          removeItem: {
            requires: (s, id: string) => s.items.some((i) => i.id === id),
            ensures: ({ before, after }) => after.items.length === before.items.length - 1,
            run: (s, id: string) => {
              s.items.update((list) => list.filter((i) => i.id !== id));
            }
          },
          setDiscount: {
            requires: (_s, pct: number) => pct >= 0 && pct <= 50,
            ensures: ({ after, input }) => after.discountPct === input,
            run: (s, pct: number) => {
              s.discountPct.set(pct);
            }
          }
        }
      });

    const skus = ['apple', 'book', 'laptop', 'coffee'];
    const report = verifyStore({
      create: createCart,
      trials: 40,
      stepsPerTrial: 50,
      seed: 42,
      generators: {
        addItem: (rng) => ({ id: rng.pick(skus), price: rng.int(1, 500) }),
        removeItem: (rng) => rng.pick(skus),
        setDiscount: (rng) => rng.int(-10, 60)
      },
      oracle: (store) => store.derived.total() <= store.derived.subtotal()
    });

    expect(report.passed).toBe(true);
    expect(report.actionsExecuted).toBeGreaterThan(500);
    expect(report.preconditionsGuarded).toBeGreaterThan(0);
    expect(report.counterexample).toBeNull();
  });

  it('catches subtle AI-generated state bugs and shrinks counterexamples automatically', () => {
    // Simulated subtle bug written by an AI agent: applying coupon twice stacks over 100%
    const createBuggyStore = () =>
      createStore({
        name: 'BuggyPromo',
        state: {
          subtotal: { initial: 100, invariant: (v: number) => v >= 0 },
          discount: { initial: 0, invariant: (v: number) => v >= 0 },
          couponApplied: { initial: false }
        },
        invariants: [
          {
            name: 'discount-never-exceeds-subtotal',
            check: (s) => s.discount <= s.subtotal || 'Discount exceeded subtotal!'
          }
        ],
        actions: {
          applyCoupon: {
            // Bug: AI forgot to check `!s.couponApplied` or cap discount at subtotal!
            run: (s) => {
              s.couponApplied.set(true);
              s.discount.update((d) => d + 60);
            }
          },
          noop: {
            run: () => {}
          }
        }
      });

    const report = verifyStore({
      create: createBuggyStore,
      trials: 20,
      stepsPerTrial: 20,
      seed: 1337,
      generators: {
        applyCoupon: () => undefined,
        noop: () => undefined
      }
    });

    expect(report.passed).toBe(false);
    expect(report.counterexample).not.toBeNull();
    // Delta-debugging shrinks the counterexample down to exactly 2 applyCoupon calls!
    expect(report.counterexample!.minimalTrace.length).toBe(2);
    expect(report.counterexample!.minimalTrace.every((s) => s.action === 'applyCoupon')).toBe(
      true
    );
    expect(report.counterexample!.errorCode).toBe('INVARIANT_VIOLATION');
  });

  it('verifies standalone functions with requires/ensures and supports verification mode toggling', () => {
    const clamp = contract({
      name: 'clamp',
      requires: (_val: number, min: number, max: number) => min <= max,
      ensures: (res, _val, min, max) => res >= min && res <= max,
      fn: (val: number, min: number, max: number) => Math.min(max, Math.max(min, val))
    });

    expect(clamp(50, 0, 10)).toBe(10);
    expect(() => clamp(5, 10, 0)).toThrow(ContractViolationError);

    const fnReport = verifyFunction({
      fn: ({ val, min, max }: { val: number; min: number; max: number }) => clamp(val, min, max),
      generate: (rng) => ({ val: rng.int(-100, 100), min: rng.int(-50, 50), max: rng.int(-50, 50) }),
      requires: ({ min, max }) => min <= max,
      ensures: (res, { min, max }) => res >= min && res <= max,
      runs: 300,
      seed: 99
    });
    expect(fnReport.passed).toBe(true);

    // Production fast-path mode disables runtime checks
    configureVerification({ mode: 'off' });
    try {
      const s = signal(10, { invariant: (v) => v >= 0 });
      s.set(-5);
      expect(s()).toBe(-5);
    } finally {
      configureVerification({ mode: 'strict' });
    }
  });
});
