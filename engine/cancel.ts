import { AsyncLocalStorage } from 'node:async_hooks';

const storage = new AsyncLocalStorage<AbortSignal>();
const active = new Set<AbortController>();

/** Sinal de cancelamento da etapa em execução. */
export const currentSignal = (): AbortSignal | undefined => storage.getStore();

export async function runCancellable<T>(task: () => Promise<T>): Promise<T> {
  const controller = new AbortController();
  active.add(controller);
  try {
    const result = await storage.run(controller.signal, task);
    controller.signal.throwIfAborted();
    return result;
  } finally {
    active.delete(controller);
  }
}

export function cancelAll(): void {
  active.forEach(controller => controller.abort());
}
