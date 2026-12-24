import { ContractViolationError, InfiniteLoopError, ReactiveCycleError } from './errors.js';

/**
 * Push-pull glitch-free fine-grained reactivity engine for veract.
 *
 * Key properties:
 * - O(1) steady-state dependency tracking via doubly-linked lists (zero Set/Array churn).
 * - Hybrid push (dirty marking) + pull (lazy versioned evaluation) guarantees glitch-free
 *   diamond resolution and skips downstream effects when computed outputs don't change.
 * - Automatic ownership disposal (createRoot / onCleanup) eliminates subscription leaks.
 * - Deterministic infinite-loop & circular-computed protection stops AI-generated bugs cleanly.
 * - Native support for Rattle-inspired signal invariants with zero-overhead opt-out.
 */

const CLEAN = 0;
const CHECK = 1;
const DIRTY = 2;
const DISPOSED = 4;
const COMPUTING = 8;

const MAX_FLUSH_ITERATIONS = 100;

export type VerificationMode = 'strict' | 'warn' | 'off';

let verificationMode: VerificationMode = 'strict';

export function configureVerification(options: { mode: VerificationMode }): void {
  verificationMode = options.mode;
}

export function getVerificationMode(): VerificationMode {
  return verificationMode;
}

export type EqualityFn<T> = (prev: T, next: T) => boolean;
export type InvariantFn<T> = (value: T) => boolean | string;

export interface SignalOptions<T> {
  name?: string;
  equals?: EqualityFn<T>;
  invariant?: InvariantFn<T>;
  invariantMessage?: string;
}

export interface ComputedOptions<T> {
  name?: string;
  equals?: EqualityFn<T>;
}

export interface EffectOptions {
  name?: string;
}

export interface ReadonlySignal<T> {
  (): T;
  readonly peek: () => T;
  readonly name: string;
  readonly _node: SourceNode<T>;
}

export interface Signal<T> extends ReadonlySignal<T> {
  set(next: T | ((prev: T) => T)): T;
  update(fn: (prev: T) => T): T;
}

interface Link {
  source: SourceNode<unknown>;
  target: SubscriberNode;
  version: number;
  prevDep: Link | null;
  nextDep: Link | null;
  prevSub: Link | null;
  nextSub: Link | null;
}

export interface Owner {
  parent: Owner | null;
  cleanups: Array<() => void> | null;
  children: Owner[] | null;
  disposed: boolean;
  errorHandler?: (err: unknown) => void;
}

export interface SourceNode<T> {
  kind: 'signal' | 'computed';
  name: string;
  value: T;
  version: number;
  subsHead: Link | null;
  subsTail: Link | null;
}

interface SignalNode<T> extends SourceNode<T> {
  kind: 'signal';
  equals: EqualityFn<T>;
  invariant?: InvariantFn<T>;
  invariantMessage?: string;
}

interface SubscriberNode {
  kind: 'computed' | 'effect';
  name: string;
  flags: number;
  depsHead: Link | null;
  depsTail: Link | null;
  depCount: number;
}

interface ComputedNode<T> extends SourceNode<T>, SubscriberNode {
  kind: 'computed';
  fn: () => T;
  equals: EqualityFn<T>;
  initialized: boolean;
}

interface EffectNode extends SubscriberNode, Owner {
  kind: 'effect';
  fn: () => void | (() => void);
  queued: boolean;
}

// Global reactive runtime state
let globalVersion = 1;
let activeObserver: SubscriberNode | null = null;
let activeDepCursor: Link | null = null;
let activeSeenSet: Set<SourceNode<unknown>> | null = null;
let activeOwner: Owner | null = null;
let batchDepth = 0;
let isFlushing = false;
const pendingEffects: EffectNode[] = [];

// Transaction journal for atomic rollback in contracted actions
interface TransactionEntry {
  node: SignalNode<unknown>;
  prevValue: unknown;
}
let activeTxLog: TransactionEntry[] | null = null;

/** @internal Used by contracts.ts for atomic action rollback */
export function _beginTransaction(): TransactionEntry[] {
  const prev = activeTxLog;
  activeTxLog = [];
  return prev ?? [];
}

/** @internal Used by contracts.ts */
export function _commitTransaction(prevLog: TransactionEntry[] | null): void {
  activeTxLog = prevLog && prevLog.length > 0 ? prevLog : null;
}

/** @internal Roll back all signal writes recorded in the current transaction */
export function _rollbackTransaction(prevLog: TransactionEntry[] | null): void {
  const log = activeTxLog;
  activeTxLog = prevLog && prevLog.length > 0 ? prevLog : null;
  if (!log || log.length === 0) return;

  // Replay in reverse order without invariant re-checks so original valid state is restored
  batch(() => {
    for (let i = log.length - 1; i >= 0; i--) {
      const entry = log[i]!;
      if (!Object.is(entry.node.value, entry.prevValue)) {
        entry.node.value = entry.prevValue;
        entry.node.version = ++globalVersion;
        propagate(entry.node, DIRTY);
      }
    }
  });
}

function linkSourceToObserver(source: SourceNode<unknown>, target: SubscriberNode): void {
  // Fast path: steady-state dependency in exact same order (zero allocations)
  if (activeDepCursor !== null && activeDepCursor.source === source) {
    activeDepCursor.version = source.version;
    activeDepCursor = activeDepCursor.nextDep;
    return;
  }

  // Deduplicate if the same signal is read multiple times in one run
  if (target.depCount > 0) {
    if (activeSeenSet !== null) {
      if (activeSeenSet.has(source)) return;
    } else if (target.depCount <= 8) {
      // Scan links already visited in this run (before activeDepCursor)
      let scan = target.depsHead;
      while (scan !== null && scan !== activeDepCursor) {
        if (scan.source === source) return;
        scan = scan.nextDep;
      }
    } else {
      // Lazily allocate Set only for large dynamic dependency lists
      activeSeenSet = new Set();
      let scan = target.depsHead;
      while (scan !== null && scan !== activeDepCursor) {
        activeSeenSet.add(scan.source);
        scan = scan.nextDep;
      }
      if (activeSeenSet.has(source)) return;
    }
  }

  const link: Link = {
    source,
    target,
    version: source.version,
    prevDep: null,
    nextDep: null,
    prevSub: null,
    nextSub: null
  };

  // Insert into target's dependency list right before activeDepCursor
  if (activeDepCursor === null) {
    const tail = target.depsTail;
    link.prevDep = tail;
    if (tail !== null) {
      tail.nextDep = link;
    } else {
      target.depsHead = link;
    }
    target.depsTail = link;
  } else {
    const prev = activeDepCursor.prevDep;
    link.prevDep = prev;
    link.nextDep = activeDepCursor;
    activeDepCursor.prevDep = link;
    if (prev !== null) {
      prev.nextDep = link;
    } else {
      target.depsHead = link;
    }
  }
  target.depCount++;
  if (activeSeenSet !== null) {
    activeSeenSet.add(source);
  }

  // Append to source's subscriber list
  const subTail = source.subsTail;
  link.prevSub = subTail;
  if (subTail !== null) {
    subTail.nextSub = link;
  } else {
    source.subsHead = link;
  }
  source.subsTail = link;
}

function unlink(link: Link): void {
  const { source, target, prevDep, nextDep, prevSub, nextSub } = link;

  if (prevDep !== null) prevDep.nextDep = nextDep;
  else target.depsHead = nextDep;

  if (nextDep !== null) nextDep.prevDep = prevDep;
  else target.depsTail = prevDep;
  target.depCount--;

  if (prevSub !== null) prevSub.nextSub = nextSub;
  else source.subsHead = nextSub;

  if (nextSub !== null) nextSub.prevSub = prevSub;
  else source.subsTail = prevSub;
}

function cleanupUnusedDeps(target: SubscriberNode, cursor: Link | null): void {
  let curr = cursor;
  while (curr !== null) {
    const next = curr.nextDep;
    unlink(curr);
    curr = next;
  }
}

function unlinkAllDeps(target: SubscriberNode): void {
  cleanupUnusedDeps(target, target.depsHead);
}

function propagate(source: SourceNode<unknown>, markFlag: number): void {
  let link = source.subsHead;
  while (link !== null) {
    const sub = link.target;
    const prevFlags = sub.flags;

    if ((prevFlags & DISPOSED) === 0) {
      const currentDirtiness = prevFlags & (CHECK | DIRTY);
      if (currentDirtiness < markFlag) {
        sub.flags = (prevFlags & ~(CHECK | DIRTY)) | markFlag;
        if (sub.kind === 'computed') {
          propagate(sub as ComputedNode<unknown>, CHECK);
        } else {
          const eff = sub as EffectNode;
          if (!eff.queued) {
            eff.queued = true;
            pendingEffects.push(eff);
          }
        }
      }
    }
    link = link.nextSub;
  }
}

function checkDepsChanged(sub: SubscriberNode): boolean {
  let link = sub.depsHead;
  while (link !== null) {
    const src = link.source;
    if (src.kind === 'computed') {
      refreshComputed(src as ComputedNode<unknown>);
    }
    if (src.version !== link.version) {
      return true;
    }
    link = link.nextDep;
  }
  return false;
}

function refreshComputed<T>(node: ComputedNode<T>): T {
  if ((node.flags & COMPUTING) !== 0) {
    throw new ReactiveCycleError(node.name);
  }

  const dirtiness = node.flags & (CHECK | DIRTY);
  if (dirtiness === CLEAN && node.initialized) {
    return node.value;
  }

  if (dirtiness === CHECK) {
    if (!checkDepsChanged(node)) {
      node.flags &= ~(CHECK | DIRTY);
      return node.value;
    }
  }

  // Recompute
  const prevObserver = activeObserver;
  const prevCursor = activeDepCursor;
  const prevSeen = activeSeenSet;

  activeObserver = node;
  activeDepCursor = node.depsHead;
  activeSeenSet = null;
  node.flags = (node.flags & ~(CHECK | DIRTY)) | COMPUTING;

  let nextValue: T;
  try {
    nextValue = node.fn();
  } finally {
    const leftover = activeDepCursor;
    activeObserver = prevObserver;
    activeDepCursor = prevCursor;
    activeSeenSet = prevSeen;
    node.flags &= ~COMPUTING;
    cleanupUnusedDeps(node, leftover);
  }

  if (!node.initialized || !node.equals(node.value, nextValue)) {
    node.value = nextValue;
    node.initialized = true;
    node.version = ++globalVersion;
  }

  return node.value;
}

function disposeOwner(owner: Owner): void {
  if (owner.disposed) return;
  owner.disposed = true;

  if (owner.children !== null) {
    for (let i = owner.children.length - 1; i >= 0; i--) {
      disposeOwner(owner.children[i]!);
    }
    owner.children.length = 0;
  }

  if (owner.cleanups !== null) {
    for (let i = owner.cleanups.length - 1; i >= 0; i--) {
      owner.cleanups[i]!();
    }
    owner.cleanups.length = 0;
  }

  if ((owner as EffectNode).kind === 'effect') {
    const eff = owner as EffectNode;
    eff.flags |= DISPOSED;
    unlinkAllDeps(eff);
  }
}

function clearOwnerChildren(owner: Owner): void {
  if (owner.children !== null && owner.children.length > 0) {
    for (let i = owner.children.length - 1; i >= 0; i--) {
      disposeOwner(owner.children[i]!);
    }
    owner.children.length = 0;
  }
  if (owner.cleanups !== null && owner.cleanups.length > 0) {
    for (let i = owner.cleanups.length - 1; i >= 0; i--) {
      owner.cleanups[i]!();
    }
    owner.cleanups.length = 0;
  }
}

function handleReactiveError(err: unknown, owner: Owner | null): void {
  let curr = owner;
  while (curr !== null) {
    if (curr.errorHandler) {
      curr.errorHandler(err);
      return;
    }
    curr = curr.parent;
  }
  throw err;
}

function runEffect(eff: EffectNode): void {
  if ((eff.flags & DISPOSED) !== 0) return;

  const dirtiness = eff.flags & (CHECK | DIRTY);
  if (dirtiness === CLEAN) return;

  if (dirtiness === CHECK) {
    if (!checkDepsChanged(eff)) {
      eff.flags &= ~(CHECK | DIRTY);
      return;
    }
  }

  // Clear previous cleanups and nested child scopes before re-running
  clearOwnerChildren(eff);

  const prevObserver = activeObserver;
  const prevCursor = activeDepCursor;
  const prevSeen = activeSeenSet;
  const prevOwner = activeOwner;

  activeObserver = eff;
  activeDepCursor = eff.depsHead;
  activeSeenSet = null;
  activeOwner = eff;
  eff.flags &= ~(CHECK | DIRTY);

  try {
    const cleanup = eff.fn();
    if (typeof cleanup === 'function') {
      if (eff.cleanups === null) eff.cleanups = [];
      eff.cleanups.push(cleanup);
    }
  } catch (err) {
    handleReactiveError(err, eff.parent);
  } finally {
    const leftover = activeDepCursor;
    activeObserver = prevObserver;
    activeDepCursor = prevCursor;
    activeSeenSet = prevSeen;
    activeOwner = prevOwner;
    cleanupUnusedDeps(eff, leftover);
  }
}

function flushEffects(): void {
  if (isFlushing || batchDepth > 0) return;
  isFlushing = true;
  let iterations = 0;
  const recentNames: string[] = [];

  try {
    while (pendingEffects.length > 0) {
      if (++iterations > MAX_FLUSH_ITERATIONS) {
        // Drain pending queue so runtime recovers cleanly after throwing
        for (let i = 0; i < pendingEffects.length; i++) {
          pendingEffects[i]!.queued = false;
        }
        pendingEffects.length = 0;
        const uniqueNames = Array.from(new Set(recentNames.slice(-8)));
        throw new InfiniteLoopError(iterations - 1, uniqueNames);
      }

      const count = pendingEffects.length;
      const batchSlice = pendingEffects.splice(0, count);
      for (let i = 0; i < batchSlice.length; i++) {
        const eff = batchSlice[i]!;
        eff.queued = false;
        if ((eff.flags & DISPOSED) === 0 && (eff.flags & (CHECK | DIRTY)) !== 0) {
          if (iterations > 10) recentNames.push(eff.name);
          runEffect(eff);
        }
      }
    }
  } finally {
    isFlushing = false;
  }
}

function checkInvariant<T>(node: SignalNode<T>, value: T): void {
  if (verificationMode === 'off' || !node.invariant) return;
  const result = node.invariant(value);
  if (result === true) return;

  const reason =
    typeof result === 'string'
      ? result
      : node.invariantMessage ?? `Invariant failed for signal "${node.name}"`;

  const err = new ContractViolationError(
    'INVARIANT_VIOLATION',
    `${reason} (received: ${safeStringify(value)})`,
    { signal: node.name, received: value }
  );

  if (verificationMode === 'warn') {
    console.warn(err.message);
    return;
  }
  throw err;
}

function safeStringify(val: unknown): string {
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

let autoId = 0;

/**
 * Create a reactive signal holding a value of type `T`.
 * Optionally attach a Rattle-inspired `invariant` that is enforced on creation and every write.
 */
export function signal<T>(initialValue: T, options?: SignalOptions<T>): Signal<T> {
  const node: SignalNode<T> = {
    kind: 'signal',
    name: options?.name ?? `signal#${++autoId}`,
    value: initialValue,
    version: 1,
    subsHead: null,
    subsTail: null,
    equals: options?.equals ?? Object.is,
    invariant: options?.invariant,
    invariantMessage: options?.invariantMessage
  };

  checkInvariant(node, initialValue);

  const read = (() => {
    if (activeObserver !== null) {
      linkSourceToObserver(node, activeObserver);
    }
    return node.value;
  }) as Signal<T>;

  if (options?.name) {
    Object.defineProperty(read, 'name', { value: node.name });
  }
  (read as { _node: SourceNode<T> })._node = node;
  (read as { peek: () => T }).peek = () => node.value;
  read.set = (next: T | ((prev: T) => T)): T => {
    const resolved =
      typeof next === 'function' ? (next as (prev: T) => T)(node.value) : next;
    if (node.equals(node.value, resolved)) {
      return node.value;
    }
    checkInvariant(node, resolved);
    if (activeTxLog !== null) {
      activeTxLog.push({ node: node as SignalNode<unknown>, prevValue: node.value });
    }
    node.value = resolved;
    node.version = ++globalVersion;
    propagate(node, DIRTY);
    if (batchDepth === 0) {
      flushEffects();
    }
    return resolved;
  };
  read.update = (fn: (prev: T) => T): T => read.set(fn);

  return read;
}

/**
 * Create a lazy, cached, glitch-free derived signal.
 * Only recomputes when read and at least one dependency's value actually changed.
 */
export function computed<T>(fn: () => T, options?: ComputedOptions<T>): ReadonlySignal<T> {
  const node: ComputedNode<T> = {
    kind: 'computed',
    name: options?.name ?? `computed#${++autoId}`,
    value: undefined as T,
    version: 0,
    subsHead: null,
    subsTail: null,
    flags: DIRTY,
    depsHead: null,
    depsTail: null,
    depCount: 0,
    fn,
    equals: options?.equals ?? Object.is,
    initialized: false
  };

  const read = (() => {
    const val = refreshComputed(node);
    if (activeObserver !== null) {
      linkSourceToObserver(node, activeObserver);
    }
    return val;
  }) as ReadonlySignal<T>;

  if (options?.name) {
    Object.defineProperty(read, 'name', { value: node.name });
  }
  (read as { _node: SourceNode<T> })._node = node;
  (read as { peek: () => T }).peek = () => refreshComputed(node);

  return read;
}

/**
 * Create a reactive effect that automatically tracks all signals read during execution.
 * No dependency arrays, no stale closures, automatic disposal under its owner scope.
 */
export function effect(fn: () => void | (() => void), options?: EffectOptions): () => void {
  const eff: EffectNode = {
    kind: 'effect',
    name: options?.name ?? `effect#${++autoId}`,
    flags: DIRTY,
    depsHead: null,
    depsTail: null,
    depCount: 0,
    parent: activeOwner,
    cleanups: null,
    children: null,
    disposed: false,
    fn,
    queued: false
  };

  if (activeOwner !== null) {
    if (activeOwner.children === null) activeOwner.children = [];
    activeOwner.children.push(eff);
  }

  runEffect(eff);

  return () => disposeOwner(eff);
}

/**
 * Batch multiple signal writes so downstream computed & effects run once, glitch-free.
 */
export function batch<T>(fn: () => T): T {
  batchDepth++;
  try {
    return fn();
  } finally {
    batchDepth--;
    if (batchDepth === 0) {
      flushEffects();
    }
  }
}

/**
 * Read signals without subscribing the currently active effect or computed.
 */
export function untrack<T>(fn: () => T): T {
  const prevObserver = activeObserver;
  const prevCursor = activeDepCursor;
  const prevSeen = activeSeenSet;
  activeObserver = null;
  activeDepCursor = null;
  activeSeenSet = null;
  try {
    return fn();
  } finally {
    activeObserver = prevObserver;
    activeDepCursor = prevCursor;
    activeSeenSet = prevSeen;
  }
}

/**
 * Create a disposable reactive ownership scope. Every effect and nested cleanup created
 * inside `fn` is cleaned up when `dispose()` is called.
 * Note: `createRoot` creates a detached lifecycle (controlled by its returned `dispose`),
 * while preserving the parent link for ErrorBoundary propagation.
 */
export function createRoot<T>(fn: (dispose: () => void) => T): T {
  const rootOwner: Owner = {
    parent: activeOwner,
    cleanups: null,
    children: null,
    disposed: false
  };

  const dispose = () => disposeOwner(rootOwner);
  const prevOwner = activeOwner;
  const prevObserver = activeObserver;
  const prevCursor = activeDepCursor;
  const prevSeen = activeSeenSet;

  activeOwner = rootOwner;
  activeObserver = null;
  activeDepCursor = null;
  activeSeenSet = null;

  try {
    return fn(dispose);
  } finally {
    activeOwner = prevOwner;
    activeObserver = prevObserver;
    activeDepCursor = prevCursor;
    activeSeenSet = prevSeen;
  }
}

/**
 * Register a cleanup callback on the current reactive owner (effect or root).
 */
export function onCleanup(fn: () => void): void {
  if (activeOwner === null) return;
  if (activeOwner.cleanups === null) activeOwner.cleanups = [];
  activeOwner.cleanups.push(fn);
}

/**
 * Register an error boundary handler on the current owner scope.
 */
export function catchError(fn: () => void, handler: (err: unknown) => void): void {
  const owner: Owner = {
    parent: activeOwner,
    cleanups: null,
    children: null,
    disposed: false,
    errorHandler: handler
  };

  if (activeOwner !== null) {
    if (activeOwner.children === null) activeOwner.children = [];
    activeOwner.children.push(owner);
  }

  const prevOwner = activeOwner;
  activeOwner = owner;
  try {
    fn();
  } catch (err) {
    handler(err);
  } finally {
    activeOwner = prevOwner;
  }
}

export function getOwner(): Owner | null {
  return activeOwner;
}

export function runWithOwner<T>(owner: Owner | null, fn: () => T): T {
  const prevOwner = activeOwner;
  activeOwner = owner;
  try {
    return fn();
  } finally {
    activeOwner = prevOwner;
  }
}
