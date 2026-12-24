import { describe, expect, it } from 'vitest';
import {
  InfiniteLoopError,
  ReactiveCycleError,
  batch,
  computed,
  createRoot,
  effect,
  onCleanup,
  signal,
  untrack
} from '../src/index.js';

describe('Push-Pull Glitch-Free Reactivity', () => {
  it('tracks signals, computed derivations, and effects cleanly', () => {
    const count = signal(1, { name: 'count' });
    const doubled = computed(() => count() * 2, { name: 'doubled' });

    const observed: number[] = [];
    const stop = effect(() => {
      observed.push(doubled());
    });

    expect(observed).toEqual([2]);
    count.set(5);
    expect(observed).toEqual([2, 10]);
    count.update((n) => n + 1);
    expect(observed).toEqual([2, 10, 12]);

    stop();
    count.set(99);
    expect(observed).toEqual([2, 10, 12]);
  });

  it('solves the Diamond Problem completely glitch-free', () => {
    const a = signal(1);
    const b = computed(() => a() * 2);
    const c = computed(() => a() * 3);
    const d = computed(() => b() + c());

    const seen: Array<{ a: number; b: number; c: number; d: number }> = [];
    const stop = effect(() => {
      seen.push({ a: a(), b: b(), c: c(), d: d() });
    });

    expect(seen).toEqual([{ a: 1, b: 2, c: 3, d: 5 }]);

    a.set(2);
    a.set(10);

    // Every single effect run must see a 100% consistent snapshot (no intermediate glitches)
    expect(seen).toEqual([
      { a: 1, b: 2, c: 3, d: 5 },
      { a: 2, b: 4, c: 6, d: 10 },
      { a: 10, b: 20, c: 30, d: 50 }
    ]);
    stop();
  });

  it('prunes downstream effects when computed output does not change', () => {
    const count = signal(1);
    const isPositive = computed(() => count() > 0);
    let effectRuns = 0;

    const stop = effect(() => {
      isPositive();
      effectRuns++;
    });

    expect(effectRuns).toBe(1);
    count.set(2);
    count.set(3);
    count.set(100);
    // isPositive stayed true -> zero wasted effect executions
    expect(effectRuns).toBe(1);

    count.set(-1);
    expect(effectRuns).toBe(2);
    stop();
  });

  it('handles dynamic dependency switching and unsubscribes stale branches', () => {
    const toggle = signal(true);
    const a = signal('A1');
    const b = signal('B1');

    const log: string[] = [];
    const stop = effect(() => {
      log.push(toggle() ? a() : b());
    });

    expect(log).toEqual(['A1']);
    b.set('B2'); // b is not active -> must not run
    expect(log).toEqual(['A1']);

    toggle.set(false);
    expect(log).toEqual(['A1', 'B2']);

    a.set('A2'); // a was unsubscribed -> must not run
    expect(log).toEqual(['A1', 'B2']);

    b.set('B3');
    expect(log).toEqual(['A1', 'B2', 'B3']);
    stop();
  });

  it('batches multiple writes into a single effect flush', () => {
    const first = signal('Ada');
    const last = signal('Lovelace');
    const full = computed(() => `${first()} ${last()}`);

    const log: string[] = [];
    const stop = effect(() => {
      log.push(full());
    });

    batch(() => {
      first.set('Grace');
      last.set('Hopper');
    });

    expect(log).toEqual(['Ada Lovelace', 'Grace Hopper']);
    stop();
  });

  it('disposes nested effects and cleanups automatically via createRoot', () => {
    const s = signal(0);
    let innerRuns = 0;
    let cleanups = 0;

    const dispose = createRoot((d) => {
      effect(() => {
        s();
        innerRuns++;
        onCleanup(() => {
          cleanups++;
        });
      });
      return d;
    });

    expect(innerRuns).toBe(1);
    expect(cleanups).toBe(0);

    s.set(1);
    expect(innerRuns).toBe(2);
    expect(cleanups).toBe(1);

    dispose();
    expect(cleanups).toBe(2);

    s.set(2);
    expect(innerRuns).toBe(2);
  });

  it('prevents AI-generated infinite reactive loops instead of freezing', () => {
    const count = signal(0, { name: 'loopyCount' });
    let stop: (() => void) | null = null;

    expect(() => {
      stop = effect(
        () => {
          const v = count();
          count.set(v + 1);
        },
        { name: 'infiniteLoopEffect' }
      );
    }).toThrow(InfiniteLoopError);

    if (stop) (stop as () => void)();

    // Runtime remains healthy after throwing InfiniteLoopError
    const healthy = signal(10);
    const seen: number[] = [];
    const stopHealthy = effect(() => {
      seen.push(healthy());
    });
    healthy.set(20);
    expect(seen).toEqual([10, 20]);
    stopHealthy();
  });

  it('detects circular computed dependencies with ReactiveCycleError', () => {
    let b!: () => number;
    const a = computed(() => b() + 1, { name: 'compA' });
    b = computed(() => a() + 1, { name: 'compB' });

    expect(() => a()).toThrow(ReactiveCycleError);
  });

  it('eliminates stale closures and Rules-of-Hooks restrictions', async () => {
    // Signals work conditionally, inside loops, and inside async closures with live reads
    const items = [signal(10), signal(20)];
    let liveRead = 0;
    const readLater = () => {
      liveRead = items[0]!() + items[1]!();
    };

    items[0]!.set(100);
    items[1]!.set(200);
    readLater();
    expect(liveRead).toBe(300);

    // untrack reads without subscribing
    const tracked = signal(1);
    const untrackedSig = signal(10);
    let runs = 0;
    const stop = effect(() => {
      tracked();
      untrack(() => untrackedSig());
      runs++;
    });
    untrackedSig.set(99);
    expect(runs).toBe(1);
    tracked.set(2);
    expect(runs).toBe(2);
    stop();
  });
});
