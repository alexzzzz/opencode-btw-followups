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
  let known = false
  let chosen = false
  let latest = 0
  let loading: Promise<void> | undefined
  let retryOnFailure = false
  let writes: Promise<void> = Promise.resolve()

  const setValue = (next: boolean) => {
    if (value === next) return
    value = next
    adapters.onChange(next)
  }

  const load = (): Promise<void> => {
    if (loading) return loading
    let episode: Promise<void>
    const started = Promise.resolve()
      .then(() => adapters.read())
      .then(
        (stored) => {
          known = true
          confirmed = stored ?? false
          if (!chosen) setValue(confirmed)
        },
        () => {},
      )
      .then(() => {
        const retry = !known && retryOnFailure
        retryOnFailure = false
        if (!retry) return
        loading = undefined
        return load()
      })
    episode = started.finally(() => {
      if (loading === episode) loading = undefined
    })
    loading = episode
    return episode
  }

  const initialRead = load()
  let initialReadSettled = false
  initialRead.then(() => {
    initialReadSettled = true
  })

  const enqueue = (enabled: boolean, seq: number): Promise<void> => {
    const run = async () => {
      while (loading) await loading
      confirmed = await adapters.write(enabled).then(
        (answer) => {
          known = true
          return answer ?? enabled
        },
        () => confirmed,
      )
      if (latest === seq) setValue(confirmed)
    }
    const next = writes.then(run, run)
    writes = next
    return next
  }

  return {
    async toggle() {
      if (!known && initialReadSettled) await load()
      chosen = true
      const seq = ++latest
      const enabled = !value
      setValue(enabled)
      return enqueue(enabled, seq)
    },
    async prepare() {
      if (!known) {
        if (loading) {
          retryOnFailure = true
          await loading
          if (!known && retryOnFailure) {
            retryOnFailure = false
            await load()
          }
        } else {
          await load()
        }
      }
      while (loading) await loading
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
