/**
 * Structured, agent-readable error types for veract.
 * Every error includes a machine-readable `code`, `details`, and remediation hint
 * so both human developers and AI coding agents can diagnose failures immediately.
 */

export type VeractErrorCode =
  | 'INFINITE_REACTIVE_LOOP'
  | 'REACTIVE_CYCLE'
  | 'CONTRACT_REQUIRES_FAILED'
  | 'CONTRACT_ENSURES_FAILED'
  | 'INVARIANT_VIOLATION'
  | 'VERIFICATION_COUNTEREXAMPLE'
  | 'INVALID_MOUNT_TARGET';

export class VeractError extends Error {
  readonly code: VeractErrorCode;
  readonly details: Record<string, unknown>;

  constructor(code: VeractErrorCode, message: string, details: Record<string, unknown> = {}) {
    super(`[veract:${code}] ${message}`);
    this.name = 'VeractError';
    this.code = code;
    this.details = details;
  }
}

export class InfiniteLoopError extends VeractError {
  constructor(iterations: number, effectNames: string[]) {
    super(
      'INFINITE_REACTIVE_LOOP',
      `Detected infinite reactive loop after ${iterations} flush iterations. ` +
        `Involved effects: [${effectNames.join(', ')}]. ` +
        `Hint: Do not unconditionally write to a signal inside an effect that reads it, or wrap non-tracked reads in untrack().`,
      { iterations, effectNames }
    );
    this.name = 'InfiniteLoopError';
  }
}

export class ReactiveCycleError extends VeractError {
  constructor(computedName: string) {
    super(
      'REACTIVE_CYCLE',
      `Circular dependency detected while evaluating computed "${computedName}".`,
      { computedName }
    );
    this.name = 'ReactiveCycleError';
  }
}

export class ContractViolationError extends VeractError {
  constructor(
    code: 'CONTRACT_REQUIRES_FAILED' | 'CONTRACT_ENSURES_FAILED' | 'INVARIANT_VIOLATION',
    message: string,
    details: Record<string, unknown> = {}
  ) {
    super(code, message, details);
    this.name = 'ContractViolationError';
  }
}
