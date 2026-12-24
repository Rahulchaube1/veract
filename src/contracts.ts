import { ContractViolationError } from './errors.js';
import {
  _beginTransaction,
  _commitTransaction,
  _rollbackTransaction,
  batch,
  computed,
  getVerificationMode,
  signal,
  untrack,
  type EqualityFn,
  type InvariantFn,
  type ReadonlySignal,
  type Signal
} from './reactivity.js';

/**
 * Rattle-inspired contract system for TypeScript UI state & actions.
 *
 * Instead of forcing humans to audit thousands of lines of AI-generated hooks and
 * effects, developers specify compact `invariant`, `requires`, and `ensures` contracts.
 * Every action executes atomically inside a reactive batch with full rollback on any
 * contract violation.
 */

export interface FieldSpec<T> {
  initial: T;
  invariant?: InvariantFn<T>;
  description?: string;
  equals?: EqualityFn<T>;
}

export type StateSpec = Record<string, FieldSpec<any>>;

export type StateSignals<S extends StateSpec> = {
  [K in keyof S]: Signal<S[K]['initial']>;
};

export type StateSnapshot<S extends StateSpec> = {
  [K in keyof S]: S[K]['initial'];
};

export type DerivedSpec<S extends StateSpec> = Record<
  string,
  (state: StateSignals<S>) => unknown
>;

export type DerivedSignals<S extends StateSpec, D extends DerivedSpec<S>> = {
  [K in keyof D]: ReadonlySignal<ReturnType<D[K]>>;
};

export interface GlobalInvariant<S extends StateSpec> {
  name: string;
  check: (snapshot: StateSnapshot<S>) => boolean | string;
}

export interface ActionContract<S extends StateSpec, Input = void, Result = void> {
  description?: string;
  /** Precondition checked before execution (Rattle `requires`) */
  requires?: (snapshot: StateSnapshot<S>, input: Input) => boolean | string;
  /** Postcondition checked after execution against before & after snapshots (Rattle `ensures`) */
  ensures?: (ctx: {
    before: StateSnapshot<S>;
    after: StateSnapshot<S>;
    input: Input;
    result: Result;
  }) => boolean | string;
  /** State transition implementation */
  run: (state: StateSignals<S>, input: Input) => Result;
}

export type ActionsSpec<S extends StateSpec> = Record<
  string,
  ActionContract<S, any, any>
>;

export type BoundActions<S extends StateSpec, A extends ActionsSpec<S>> = {
  [K in keyof A]: A[K] extends ActionContract<S, infer I, infer R>
    ? [I] extends [void]
      ? () => R
      : (input: I) => R
    : never;
};

export interface StoreManifest {
  name: string;
  fields: Array<{ name: string; description?: string; hasInvariant: boolean }>;
  globalInvariants: string[];
  derived: string[];
  actions: Array<{
    name: string;
    description?: string;
    hasRequires: boolean;
    hasEnsures: boolean;
  }>;
}

export interface VerifiedStore<
  S extends StateSpec,
  D extends DerivedSpec<S>,
  A extends ActionsSpec<S>
> {
  readonly name: string;
  readonly state: StateSignals<S>;
  readonly derived: DerivedSignals<S, D>;
  readonly actions: BoundActions<S, A>;
  /** Capture a plain JSON-friendly snapshot of all signal values */
  snapshot(): StateSnapshot<S>;
  /** Atomically restore all signals to a previous snapshot (re-checking invariants) */
  restore(snap: StateSnapshot<S>): void;
  /** Explicitly check all global invariants against current state */
  checkInvariants(): void;
  /** Machine- and human-readable specification manifest for code audits & AI agents */
  describe(): StoreManifest;
}

export interface StoreDefinition<
  S extends StateSpec,
  D extends DerivedSpec<S>,
  A extends ActionsSpec<S>
> {
  name: string;
  state: S;
  invariants?: Array<GlobalInvariant<S>>;
  derived?: D;
  actions: A;
}

function handleContractFailure(
  code: 'CONTRACT_REQUIRES_FAILED' | 'CONTRACT_ENSURES_FAILED' | 'INVARIANT_VIOLATION',
  message: string,
  details: Record<string, unknown>
): void {
  const err = new ContractViolationError(code, message, details);
  if (getVerificationMode() === 'warn') {
    console.warn(err.message);
    return;
  }
  throw err;
}

/**
 * Create a contract-verified reactive store.
 * All actions execute atomically inside a batch, verify `requires` before running,
 * verify all signal + global `invariants` and `ensures` after running, and roll back
 * every signal mutation if any check fails.
 */
export function createStore<
  S extends StateSpec,
  D extends DerivedSpec<S> = Record<string, never>,
  A extends ActionsSpec<S> = Record<string, never>
>(def: StoreDefinition<S, D, A>): VerifiedStore<S, D, A> {
  const stateObj = {} as StateSignals<S>;
  const fieldKeys = Object.keys(def.state) as Array<keyof S>;

  for (const key of fieldKeys) {
    const spec = def.state[key]!;
    stateObj[key] = signal(spec.initial, {
      name: `${def.name}.${String(key)}`,
      invariant: spec.invariant,
      invariantMessage: spec.description
        ? `Invariant "${spec.description}" failed on ${def.name}.${String(key)}`
        : undefined,
      equals: spec.equals
    });
  }

  const snapshot = (): StateSnapshot<S> =>
    untrack(() => {
      const snap = {} as StateSnapshot<S>;
      for (const key of fieldKeys) {
        snap[key] = stateObj[key].peek();
      }
      return snap;
    });

  const globalInvariants = def.invariants ?? [];

  const checkInvariants = (): void => {
    if (getVerificationMode() === 'off' || globalInvariants.length === 0) return;
    const snap = snapshot();
    for (let i = 0; i < globalInvariants.length; i++) {
      const inv = globalInvariants[i]!;
      const res = inv.check(snap);
      if (res !== true) {
        const msg =
          typeof res === 'string'
            ? res
            : `Global invariant "${inv.name}" violated on store "${def.name}"`;
        handleContractFailure('INVARIANT_VIOLATION', msg, {
          store: def.name,
          invariant: inv.name,
          snapshot: snap
        });
      }
    }
  };

  // Validate initial global invariants right on store construction
  checkInvariants();

  const derivedObj = {} as DerivedSignals<S, D>;
  if (def.derived) {
    for (const key of Object.keys(def.derived) as Array<keyof D>) {
      const fn = def.derived[key]!;
      derivedObj[key] = computed(() => fn(stateObj), {
        name: `${def.name}.derived.${String(key)}`
      }) as DerivedSignals<S, D>[typeof key];
    }
  }

  const boundActions = {} as BoundActions<S, A>;
  for (const actionKey of Object.keys(def.actions) as Array<keyof A>) {
    const spec = def.actions[actionKey]!;
    const actionName = `${def.name}.${String(actionKey)}`;

    boundActions[actionKey] = ((input: unknown) => {
      const mode = getVerificationMode();
      const before = mode !== 'off' ? snapshot() : (null as unknown as StateSnapshot<S>);

      // 1. Check precondition (`requires`) BEFORE touching any state
      if (mode !== 'off' && spec.requires) {
        const reqResult = spec.requires(before, input);
        if (reqResult !== true) {
          const msg =
            typeof reqResult === 'string'
              ? reqResult
              : `Precondition (requires) failed for action "${actionName}"`;
          handleContractFailure('CONTRACT_REQUIRES_FAILED', msg, {
            action: actionName,
            input,
            before
          });
        }
      }

      // 2. Execute inside atomic transaction + reactive batch so effects NEVER see rolled-back state
      const prevTx = mode !== 'off' ? _beginTransaction() : null;
      let result!: unknown;
      batch(() => {
        try {
          result = spec.run(stateObj, input);

          // 3. Verify global invariants & postcondition (`ensures`) BEFORE flushing effects
          if (mode !== 'off') {
            checkInvariants();
            if (spec.ensures) {
              const after = snapshot();
              const ensResult = spec.ensures({ before, after, input, result });
              if (ensResult !== true) {
                const msg =
                  typeof ensResult === 'string'
                    ? ensResult
                    : `Postcondition (ensures) failed for action "${actionName}"`;
                handleContractFailure('CONTRACT_ENSURES_FAILED', msg, {
                  action: actionName,
                  input,
                  before,
                  after,
                  result
                });
              }
            }
            _commitTransaction(prevTx);
          }
        } catch (err) {
          // Atomic rollback BEFORE batch exits so UI effects never observe corrupted state
          if (mode !== 'off') {
            _rollbackTransaction(prevTx);
          }
          throw err;
        }
      });

      return result;
    }) as BoundActions<S, A>[typeof actionKey];
  }

  const restore = (snap: StateSnapshot<S>): void => {
    const prevTx = _beginTransaction();
    try {
      batch(() => {
        for (const key of fieldKeys) {
          stateObj[key].set(snap[key]);
        }
      });
      checkInvariants();
      _commitTransaction(prevTx);
    } catch (err) {
      _rollbackTransaction(prevTx);
      throw err;
    }
  };

  const describe = (): StoreManifest => ({
    name: def.name,
    fields: fieldKeys.map((k) => ({
      name: String(k),
      description: def.state[k]!.description,
      hasInvariant: Boolean(def.state[k]!.invariant)
    })),
    globalInvariants: globalInvariants.map((i) => i.name),
    derived: def.derived ? Object.keys(def.derived) : [],
    actions: Object.keys(def.actions).map((k) => ({
      name: k,
      description: def.actions[k]!.description,
      hasRequires: Boolean(def.actions[k]!.requires),
      hasEnsures: Boolean(def.actions[k]!.ensures)
    }))
  });

  return {
    name: def.name,
    state: stateObj,
    derived: derivedObj,
    actions: boundActions,
    snapshot,
    restore,
    checkInvariants,
    describe
  };
}

/**
 * Wrap a standalone function with Rattle-style `requires` and `ensures` contracts.
 */
export function contract<Args extends unknown[], Result>(spec: {
  name: string;
  requires?: (...args: Args) => boolean | string;
  ensures?: (result: Result, ...args: Args) => boolean | string;
  fn: (...args: Args) => Result;
}): (...args: Args) => Result {
  return (...args: Args): Result => {
    const mode = getVerificationMode();
    if (mode !== 'off' && spec.requires) {
      const ok = spec.requires(...args);
      if (ok !== true) {
        const msg =
          typeof ok === 'string' ? ok : `Precondition (requires) failed for "${spec.name}"`;
        handleContractFailure('CONTRACT_REQUIRES_FAILED', msg, { name: spec.name, args });
      }
    }

    const result = spec.fn(...args);

    if (mode !== 'off' && spec.ensures) {
      const ok = spec.ensures(result, ...args);
      if (ok !== true) {
        const msg =
          typeof ok === 'string' ? ok : `Postcondition (ensures) failed for "${spec.name}"`;
        handleContractFailure('CONTRACT_ENSURES_FAILED', msg, {
          name: spec.name,
          args,
          result
        });
      }
    }

    return result;
  };
}
