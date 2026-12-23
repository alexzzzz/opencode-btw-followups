export type Listeners<Args extends readonly unknown[]> = {
  readonly add: (handler: (...args: Args) => void) => () => void
  readonly emit: (...args: Args) => void
  readonly clear: () => void
}

export const createListeners = <Args extends readonly unknown[] = []>(): Listeners<Args> => {
  const handlers = new Set<(...args: Args) => void>()
  return {
    add(handler) {
      handlers.add(handler)
      return () => {
        handlers.delete(handler)
      }
    },
    emit(...args) {
      for (const handler of [...handlers]) handler(...args)
    },
    clear() {
      handlers.clear()
    },
  }
}
