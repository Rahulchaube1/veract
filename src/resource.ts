import { batch, effect, onCleanup, signal, type ReadonlySignal } from './reactivity.js';

/**
 * Race-condition-proof async resource primitive.
 *
 * Directly eliminates one of the top bugs in AI-generated React code (`useEffect` fetches
 * without cancellation, stale responses overwriting newer state, missing loading/error states):
 * - Automatically creates and aborts an `AbortController` whenever the source signal changes
 *   or the owning scope unmounts.
 * - Uses monotonic request IDs so late-resolving stale promises are guaranteed to be dropped.
 * - Exposes exhaustive discriminated state (`idle | loading | ready | error`).
 */

export type ResourceState<T, E = unknown> =
  | { status: 'idle'; data: undefined; error: undefined }
  | { status: 'loading'; data: T | undefined; error: undefined }
  | { status: 'ready'; data: T; error: undefined }
  | { status: 'error'; data: T | undefined; error: E };

export interface Resource<T, E = unknown> {
  readonly state: ReadonlySignal<ResourceState<T, E>>;
  readonly data: () => T | undefined;
  readonly error: () => E | undefined;
  readonly loading: () => boolean;
  readonly status: () => ResourceState<T, E>['status'];
  refetch(): void;
  dispose(): void;
}

export function createResource<Source, T, E = unknown>(
  source: () => Source | null | undefined | false,
  fetcher: (source: Source, ctx: { signal: AbortSignal }) => Promise<T>
): Resource<T, E> {
  const stateSignal = signal<ResourceState<T, E>>(
    { status: 'idle', data: undefined, error: undefined },
    { name: 'resource.state' }
  );
  const trigger = signal(0, { name: 'resource.trigger' });

  let requestId = 0;
  let activeController: AbortController | null = null;

  const stop = effect(
    () => {
      // Track refetch trigger and source signal
      trigger();
      const src = source();

      if (activeController) {
        activeController.abort();
        activeController = null;
      }

      if (src === null || src === undefined || src === false) {
        requestId++;
        stateSignal.set({ status: 'idle', data: undefined, error: undefined });
        return;
      }

      const id = ++requestId;
      const controller = new AbortController();
      activeController = controller;

      const prevData = stateSignal.peek().data;
      stateSignal.set({ status: 'loading', data: prevData, error: undefined });

      Promise.resolve()
        .then(() => fetcher(src, { signal: controller.signal }))
        .then(
          (data) => {
            if (id !== requestId || controller.signal.aborted) return;
            batch(() => {
              stateSignal.set({ status: 'ready', data, error: undefined });
            });
          },
          (err) => {
            if (id !== requestId || controller.signal.aborted) return;
            batch(() => {
              stateSignal.set({ status: 'error', data: prevData, error: err as E });
            });
          }
        );

      onCleanup(() => {
        controller.abort();
        if (activeController === controller) {
          activeController = null;
        }
      });
    },
    { name: 'resource.effect' }
  );

  return {
    state: stateSignal,
    data: () => stateSignal().data,
    error: () => stateSignal().error,
    loading: () => stateSignal().status === 'loading',
    status: () => stateSignal().status,
    refetch: () => {
      trigger.update((n) => n + 1);
    },
    dispose: () => {
      requestId++;
      if (activeController) {
        activeController.abort();
        activeController = null;
      }
      stop();
    }
  };
}
