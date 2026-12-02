/** Receives a read-only copy of an emitted event. */
export type EmitterListener<T> = (event: Readonly<T>) => void;

/**
 * Small typed event bus shared by the in-memory stores. A failing listener is
 * logged and never interrupts the other listeners or the caller.
 */
export class Emitter<T> {
  private readonly listeners = new Set<EmitterListener<T>>();
  private readonly label: string;

  constructor(label: string) {
    this.label = label;
  }

  subscribe(listener: EmitterListener<T>): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: Readonly<T>): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        console.error(`${this.label} listener failed:`, error);
      }
    }
  }
}
