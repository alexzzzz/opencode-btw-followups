export const CONFIRM_MS = 4000

export const QUICK_WINDOW_MS = 300

export const GUARD_MS = 400

export type ClearTimer = {
  readonly now: () => number
  readonly after: (ms: number, run: () => void) => () => void
}

export type ClearPress = {
  readonly eventType?: string
  readonly repeated?: boolean
}

export const timeoutTimer = (): ClearTimer => ({
  now: () => Date.now(),
  after(ms: number, run: () => void) {
    const id = setTimeout(run, ms)
    return () => clearTimeout(id)
  },
})

export type ClearConfirmOptions = {
  readonly count: () => number
  readonly clear: () => void
  readonly timer: ClearTimer
  readonly onArmed?: (armed: boolean) => void
}

export type ClearConfirm = {
  readonly armed: () => boolean
  readonly press: (event?: ClearPress) => void
  readonly release: () => void
  readonly disarm: () => void
}

type Phase = "idle" | "armed" | "guard"

export const createClearConfirm = (options: ClearConfirmOptions): ClearConfirm => {
  let phase: Phase = "idle"
  let armedAt = 0
  let released = false
  let cancelExpiry: (() => void) | undefined
  let cancelGuard: (() => void) | undefined

  const stopTimers = () => {
    cancelExpiry?.()
    cancelExpiry = undefined
    cancelGuard?.()
    cancelGuard = undefined
  }

  const setPhase = (next: Phase) => {
    if (phase === next) return
    const wasArmed = phase !== "idle"
    phase = next
    const armed = phase !== "idle"
    if (wasArmed !== armed) options.onArmed?.(armed)
  }

  const disarm = () => {
    stopTimers()
    released = false
    setPhase("idle")
  }

  const finish = () => {
    disarm()
    if (options.count() > 0) options.clear()
  }

  const arm = (now: number) => {
    stopTimers()
    released = false
    armedAt = now
    setPhase("armed")
    cancelExpiry = options.timer.after(CONFIRM_MS, () => {
      cancelExpiry = undefined
      disarm()
    })
  }

  const press = (event?: ClearPress) => {
    if (event?.repeated === true || event?.eventType === "repeat") return
    if (options.count() <= 0) {
      if (phase !== "idle") disarm()
      return
    }
    const now = options.timer.now()
    if (phase === "idle") {
      arm(now)
      return
    }
    if (phase === "guard") {
      disarm()
      return
    }
    if (released) {
      finish()
      return
    }
    if (now - armedAt <= QUICK_WINDOW_MS) {
      cancelExpiry?.()
      cancelExpiry = undefined
      setPhase("guard")
      cancelGuard = options.timer.after(GUARD_MS, () => {
        cancelGuard = undefined
        finish()
      })
      return
    }
    arm(now)
  }

  const release = () => {
    if (phase === "armed") released = true
  }

  return {
    armed: () => phase !== "idle",
    press,
    release,
    disarm,
  }
}
