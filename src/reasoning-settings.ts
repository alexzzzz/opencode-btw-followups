export type ReasoningSettingsAdapters = {
  readonly read: () => Promise<boolean | undefined>
  readonly write: (enabled: boolean) => Promise<boolean | undefined>
  readonly onChange: (enabled: boolean) => void
}

export type ReasoningSettings = {
  readonly toggle: () => Promise<void>
  readonly prepare: () => Promise<boolean>
}

export const createReasoningSettings = (
  adapters: ReasoningSettingsAdapters,
): ReasoningSettings => {
  let value = false
  let confirmed = false
  let chosen = false
  let latest = 0
  let writes: Promise<void> = Promise.resolve()

  const setValue = (next: boolean) => {
    if (value === next) return
    value = next
    adapters.onChange(next)
  }

  const loaded = Promise.resolve()
    .then(() => adapters.read())
    .then(
      (stored) => {
        confirmed = stored ?? false
        if (!chosen) setValue(confirmed)
      },
      () => {
        confirmed = false
        if (!chosen) setValue(false)
      },
    )

  const enqueue = (enabled: boolean, seq: number): Promise<void> => {
    const run = async () => {
      await loaded
      confirmed = await adapters.write(enabled).then(
        (answer) => answer ?? enabled,
        () => confirmed,
      )
      if (latest === seq) setValue(confirmed)
    }
    const next = writes.then(run, run)
    writes = next
    return next
  }

  return {
    toggle() {
      chosen = true
      const seq = ++latest
      const enabled = !value
      setValue(enabled)
      return enqueue(enabled, seq)
    },
    async prepare() {
      await loaded
      let tail = writes
      await tail
      while (tail !== writes) {
        tail = writes
        await tail
      }
      return value
    },
  }
}
