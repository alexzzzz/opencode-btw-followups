export type ReasoningSettingsAdapters = {
  readonly read: () => Promise<boolean | undefined>
  readonly write: (enabled: boolean) => Promise<boolean | undefined>
  readonly clock: () => number
  readonly onChange: (enabled: boolean) => void
}

export type ReasoningSettings = {
  readonly current: () => boolean
  readonly toggle: () => Promise<void>
  readonly prepare: () => Promise<boolean>
}

type Stamp = {
  readonly at: number
  readonly seq: number
}

const sameStamp = (left: Stamp | undefined, right: Stamp): boolean =>
  left !== undefined && left.at === right.at && left.seq === right.seq

export const createReasoningSettings = (
  adapters: ReasoningSettingsAdapters,
): ReasoningSettings => {
  let value = false
  let confirmed = false
  let chosen = false
  let sequence = 0
  let latest: Stamp | undefined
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

  const enqueue = (enabled: boolean, stamp: Stamp): Promise<void> => {
    const run = async () => {
      await loaded
      try {
        const answer = await adapters.write(enabled)
        confirmed = answer ?? enabled
        if (sameStamp(latest, stamp)) setValue(confirmed)
      } catch {
        if (sameStamp(latest, stamp)) setValue(confirmed)
      }
    }
    const next = writes.then(run, run)
    writes = next
    return next
  }

  return {
    current: () => value,
    toggle() {
      chosen = true
      const stamp: Stamp = { at: adapters.clock(), seq: ++sequence }
      latest = stamp
      const enabled = !value
      setValue(enabled)
      return enqueue(enabled, stamp)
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
