import { ContractViolationError } from './errors.js';
import type { ActionsSpec, DerivedSpec, StateSpec, VerifiedStore } from './contracts.js';

/**
 * Deterministic seeded model checker & property-based verifier for veract stores and functions.
 *
 * Inspired by Anthropic's Rattle workflow (AI writes code, deterministic checker verifies
 * contracts automatically), adapted for millisecond-fast JavaScript/TypeScript CI & agent loops.
 * Includes automatic counterexample shrinking via delta-debugging.
 */

export interface SeededRng {
  next(): number;
  int(min: number, maxInclusive: number): number;
  bool(): boolean;
  pick<T>(items: readonly T[]): T;
  string(maxLen?: number): string;
}

export function createRng(seed: number): SeededRng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const int = (min: number, maxInclusive: number): number =>
    min + Math.floor(next() * (maxInclusive - min + 1));

  const bool = (): boolean => next() < 0.5;

  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) throw new Error('Cannot pick from empty array');
    return items[Math.floor(next() * items.length)]!;
  };

  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789 ';
  const string = (maxLen = 12): string => {
    const len = int(0, maxLen);
    let out = '';
    for (let i = 0; i < len; i++) {
      out += alphabet[Math.floor(next() * alphabet.length)];
    }
    return out;
  };

  return { next, int, bool, pick, string };
}

export interface TraceStep {
  action: string;
  input: unknown;
}

export interface VerificationCounterexample {
  minimalTrace: TraceStep[];
  originalLength: number;
  errorCode: string;
  errorMessage: string;
  failingSnapshot: unknown;
}

export interface StoreVerificationReport {
  passed: boolean;
  storeName: string;
  seed: number;
  trialsRun: number;
  actionsExecuted: number;
  preconditionsGuarded: number;
  durationMs: number;
  counterexample: VerificationCounterexample | null;
}

export interface VerifyStoreOptions<
  S extends StateSpec,
  D extends DerivedSpec<S>,
  A extends ActionsSpec<S>
> {
  create: () => VerifiedStore<S, D, A>;
  /** Input generator for each action to test */
  generators: {
    [K in keyof A]?: (rng: SeededRng) => unknown;
  };
  /** Optional extra oracle assertion run after every successful step */
  oracle?: (store: VerifiedStore<S, D, A>, trace: readonly TraceStep[]) => boolean | string;
  trials?: number;
  stepsPerTrial?: number;
  seed?: number;
}

function replayTrace<
  S extends StateSpec,
  D extends DerivedSpec<S>,
  A extends ActionsSpec<S>
>(
  create: () => VerifiedStore<S, D, A>,
  trace: readonly TraceStep[],
  oracle?: (store: VerifiedStore<S, D, A>, trace: readonly TraceStep[]) => boolean | string
): { failed: boolean; error?: unknown; snapshot?: unknown } {
  const store = create();
  const executed: TraceStep[] = [];

  for (let i = 0; i < trace.length; i++) {
    const step = trace[i]!;
    const before = JSON.stringify(store.snapshot());
    try {
      const fn = (store.actions as Record<string, (input: unknown) => unknown>)[step.action];
      if (!fn) throw new Error(`Unknown action "${step.action}"`);
      fn(step.input);
      executed.push(step);
      store.checkInvariants();
      if (oracle) {
        const res = oracle(store, executed);
        if (res !== true) {
          throw new ContractViolationError(
            'INVARIANT_VIOLATION',
            typeof res === 'string' ? res : 'Custom verification oracle failed',
            { step, snapshot: store.snapshot() }
          );
        }
      }
    } catch (err) {
      // Precondition rejections are expected when fuzzing random inputs,
      // PROVIDED the store remained completely unchanged!
      if (err instanceof ContractViolationError && err.code === 'CONTRACT_REQUIRES_FAILED') {
        const after = JSON.stringify(store.snapshot());
        if (before !== after) {
          return {
            failed: true,
            error: new Error(
              `State mutated despite CONTRACT_REQUIRES_FAILED on "${step.action}"`
            ),
            snapshot: store.snapshot()
          };
        }
        continue;
      }
      return { failed: true, error: err, snapshot: store.snapshot() };
    }
  }
  return { failed: false };
}

/**
 * Delta-debugging shrinker: reduces a failing action trace to a minimal reproducible sequence.
 */
function shrinkTrace<
  S extends StateSpec,
  D extends DerivedSpec<S>,
  A extends ActionsSpec<S>
>(
  create: () => VerifiedStore<S, D, A>,
  failingTrace: TraceStep[],
  oracle?: (store: VerifiedStore<S, D, A>, trace: readonly TraceStep[]) => boolean | string
): { trace: TraceStep[]; error: unknown; snapshot: unknown } {
  let best = failingTrace.slice();
  let lastResult = replayTrace(create, best, oracle);

  let improved = true;
  while (improved && best.length > 1) {
    improved = false;
    // Try removing single steps from the front/middle/end
    for (let i = 0; i < best.length; i++) {
      const candidate = best.slice(0, i).concat(best.slice(i + 1));
      const res = replayTrace(create, candidate, oracle);
      if (res.failed) {
        best = candidate;
        lastResult = res;
        improved = true;
        break;
      }
    }
  }

  return { trace: best, error: lastResult.error, snapshot: lastResult.snapshot };
}

/**
 * Deterministically verify a VerifiedStore against all signal invariants, global invariants,
 * action `requires`/`ensures` contracts, atomic rollback guarantees, and optional custom oracles.
 */
export function verifyStore<
  S extends StateSpec,
  D extends DerivedSpec<S>,
  A extends ActionsSpec<S>
>(options: VerifyStoreOptions<S, D, A>): StoreVerificationReport {
  const trials = options.trials ?? 40;
  const stepsPerTrial = options.stepsPerTrial ?? 50;
  const seed = options.seed ?? 0x5eed1234;
  const rng = createRng(seed);
  const start = performance.now();

  const sampleStore = options.create();
  const storeName = sampleStore.name;
  const actionNames = Object.keys(options.generators);
  if (actionNames.length === 0) {
    throw new Error(`verifyStore("${storeName}") requires at least one action generator`);
  }

  let actionsExecuted = 0;
  let preconditionsGuarded = 0;

  for (let t = 0; t < trials; t++) {
    const store = options.create();
    const trace: TraceStep[] = [];

    for (let s = 0; s < stepsPerTrial; s++) {
      const actionName = rng.pick(actionNames);
      const gen = (options.generators as Record<string, (r: SeededRng) => unknown>)[actionName]!;
      const input = gen(rng);
      const step: TraceStep = { action: actionName, input };
      const before = JSON.stringify(store.snapshot());

      try {
        const fn = (store.actions as Record<string, (inp: unknown) => unknown>)[actionName]!;
        fn(input);
        trace.push(step);
        actionsExecuted++;
        store.checkInvariants();

        if (options.oracle) {
          const ok = options.oracle(store, trace);
          if (ok !== true) {
            throw new ContractViolationError(
              'INVARIANT_VIOLATION',
              typeof ok === 'string' ? ok : 'Verification oracle failed',
              { step, snapshot: store.snapshot() }
            );
          }
        }
      } catch (err) {
        if (err instanceof ContractViolationError && err.code === 'CONTRACT_REQUIRES_FAILED') {
          preconditionsGuarded++;
          const after = JSON.stringify(store.snapshot());
          if (before === after) {
            continue;
          }
        }

        trace.push(step);
        const shrunk = shrinkTrace(options.create, trace, options.oracle);
        const errObj = shrunk.error instanceof Error ? shrunk.error : new Error(String(shrunk.error));
        const errCode =
          shrunk.error instanceof ContractViolationError ? shrunk.error.code : 'UNEXPECTED_ERROR';

        return {
          passed: false,
          storeName,
          seed,
          trialsRun: t + 1,
          actionsExecuted,
          preconditionsGuarded,
          durationMs: performance.now() - start,
          counterexample: {
            minimalTrace: shrunk.trace,
            originalLength: trace.length,
            errorCode: errCode,
            errorMessage: errObj.message,
            failingSnapshot: shrunk.snapshot
          }
        };
      }
    }
  }

  return {
    passed: true,
    storeName,
    seed,
    trialsRun: trials,
    actionsExecuted,
    preconditionsGuarded,
    durationMs: performance.now() - start,
    counterexample: null
  };
}

export interface FunctionVerificationReport<Input> {
  passed: boolean;
  runs: number;
  preconditionsSkipped: number;
  seed: number;
  durationMs: number;
  failingInput: Input | null;
  errorMessage: string | null;
}

/**
 * Property-based contract verifier for standalone functions with `requires` / `ensures`.
 */
export function verifyFunction<Input, Result>(options: {
  fn: (input: Input) => Result;
  generate: (rng: SeededRng) => Input;
  requires?: (input: Input) => boolean;
  ensures: (result: Result, input: Input) => boolean | string;
  runs?: number;
  seed?: number;
}): FunctionVerificationReport<Input> {
  const runs = options.runs ?? 200;
  const seed = options.seed ?? 0xcafe1234;
  const rng = createRng(seed);
  const start = performance.now();
  let preconditionsSkipped = 0;

  for (let i = 0; i < runs; i++) {
    const input = options.generate(rng);
    if (options.requires && !options.requires(input)) {
      preconditionsSkipped++;
      continue;
    }
    try {
      const result = options.fn(input);
      const ok = options.ensures(result, input);
      if (ok !== true) {
        return {
          passed: false,
          runs: i + 1,
          preconditionsSkipped,
          seed,
          durationMs: performance.now() - start,
          failingInput: input,
          errorMessage: typeof ok === 'string' ? ok : 'Postcondition (ensures) returned false'
        };
      }
    } catch (err) {
      return {
        passed: false,
        runs: i + 1,
        preconditionsSkipped,
        seed,
        durationMs: performance.now() - start,
        failingInput: input,
        errorMessage: err instanceof Error ? err.message : String(err)
      };
    }
  }

  return {
    passed: true,
    runs,
    preconditionsSkipped,
    seed,
    durationMs: performance.now() - start,
    failingInput: null,
    errorMessage: null
  };
}
