/** A set of listeners, and what hands each of them a value in turn. */
export function listeners<T>() {
  const all = new Set<(value: T) => void>();
  return {
    add(listener: (value: T) => void): () => void {
      all.add(listener);
      return () => {
        all.delete(listener);
      };
    },
    emit(value: T): void {
      for (const listener of [...all]) listener(value);
    },
  };
}
