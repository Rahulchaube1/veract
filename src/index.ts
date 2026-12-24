// Core push-pull fine-grained reactivity
export {
  batch,
  catchError,
  computed,
  configureVerification,
  createRoot,
  effect,
  getOwner,
  getVerificationMode,
  onCleanup,
  runWithOwner,
  signal,
  untrack,
  type ComputedOptions,
  type EffectOptions,
  type EqualityFn,
  type InvariantFn,
  type Owner,
  type ReadonlySignal,
  type Signal,
  type SignalOptions,
  type VerificationMode
} from './reactivity.js';

// Rattle-inspired contracts & verified stores
export {
  contract,
  createStore,
  type ActionContract,
  type ActionsSpec,
  type BoundActions,
  type DerivedSignals,
  type DerivedSpec,
  type FieldSpec,
  type GlobalInvariant,
  type StateSignals,
  type StateSnapshot,
  type StateSpec,
  type StoreDefinition,
  type StoreManifest,
  type VerifiedStore
} from './contracts.js';

// Race-condition-proof async primitive
export { createResource, type Resource, type ResourceState } from './resource.js';

// Zero-VDOM Direct-DOM renderer & control flow
export {
  appendChild,
  bindText,
  ErrorBoundary,
  For,
  Fragment,
  h,
  Match,
  mount,
  Show,
  Switch,
  template,
  type Child,
  type Component,
  type MatchProps,
  type Props
} from './dom.js';

// Structured errors
export {
  ContractViolationError,
  InfiniteLoopError,
  ReactiveCycleError,
  VeractError,
  type VeractErrorCode
} from './errors.js';

// Deterministic model checker & verifier
export {
  createRng,
  verifyFunction,
  verifyStore,
  type FunctionVerificationReport,
  type SeededRng,
  type StoreVerificationReport,
  type TraceStep,
  type VerificationCounterexample,
  type VerifyStoreOptions
} from './verify.js';
