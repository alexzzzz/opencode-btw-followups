import { describe, expect, test } from "bun:test"
import {
  CONFIRM_MS,
  GUARD_MS,
  QUICK_WINDOW_MS,
  createClearConfirm,
  type ClearTimer,
} from "../src/confirm.ts"

type Task = {
  readonly at: number
  readonly order: number
  readonly run: () => void
  cancelled: boolean
}

const makeClock = () => {
  let time = 0
  let order = 0
  const tasks: Task[] = []
  const timer: ClearTimer = {
    now: () => time,
    after(ms, run) {
      const task: Task = { at: time + ms, order: order++, run, cancelled: false }
      tasks.push(task)
      return () => {
        task.cancelled = true
      }
    },
  }
  const advance = (ms: number) => {
    const target = time + ms
    while (true) {
      const next = tasks
        .filter((task) => !task.cancelled && task.at <= target)
        .sort((left, right) => left.at - right.at || left.order - right.order)[0]
      if (!next) break
      tasks.splice(tasks.indexOf(next), 1)
      time = next.at
      next.run()
    }
    time = target
  }
  return { timer, advance }
}

const setup = (initialCount = 2) => {
  const clock = makeClock()
  let count = initialCount
  let cleared = 0
  const changes: boolean[] = []
  const confirm = createClearConfirm({
    count: () => count,
    clear: () => {
      cleared += 1
    },
    timer: clock.timer,
    onArmed: (armed) => changes.push(armed),
  })
  return {
    confirm,
    clock,
    changes,
    cleared: () => cleared,
    setCount: (value: number) => {
      count = value
    },
  }
}

describe("clear confirmation", () => {
  test("two deliberate presses with a release between them confirm at once", () => {
    const { confirm, clock, changes, cleared } = setup()
    confirm.press()
    expect(confirm.armed()).toBe(true)
    expect(cleared()).toBe(0)
    clock.advance(80)
    confirm.release()
    clock.advance(120)
    confirm.press()
    expect(cleared()).toBe(1)
    expect(confirm.armed()).toBe(false)
    expect(changes).toEqual([true, false])
    clock.advance(CONFIRM_MS + GUARD_MS)
    expect(cleared()).toBe(1)
  })

  test("a deliberate second press can come late while the warning is up", () => {
    const { confirm, clock, cleared } = setup()
    confirm.press()
    clock.advance(50)
    confirm.release()
    clock.advance(2000)
    confirm.press()
    expect(cleared()).toBe(1)
  })

  test("the warning disarms after four seconds", () => {
    const { confirm, clock, changes, cleared } = setup()
    confirm.press()
    clock.advance(CONFIRM_MS - 1)
    expect(confirm.armed()).toBe(true)
    clock.advance(1)
    expect(confirm.armed()).toBe(false)
    expect(changes).toEqual([true, false])
    confirm.release()
    confirm.press()
    expect(cleared()).toBe(0)
    expect(confirm.armed()).toBe(true)
  })

  test("a repeated press never arms or confirms", () => {
    const { confirm, clock, cleared } = setup()
    confirm.press({ repeated: true })
    confirm.press({ eventType: "repeat" })
    expect(confirm.armed()).toBe(false)
    expect(cleared()).toBe(0)
    confirm.press()
    expect(confirm.armed()).toBe(true)
    clock.advance(150)
    confirm.press({ repeated: true })
    confirm.press({ eventType: "repeat" })
    confirm.press({ repeated: true, eventType: "press" })
    expect(confirm.armed()).toBe(true)
    expect(cleared()).toBe(0)
    confirm.release()
    confirm.press({ repeated: true })
    expect(cleared()).toBe(0)
  })

  test("a held key with repeat metadata never confirms at any rate", () => {
    for (const gap of [16, 33, 60, 120, 250, 300, 450, 800]) {
      const { confirm, clock, cleared } = setup()
      confirm.press()
      for (let step = 0; step < 20; step += 1) {
        clock.advance(gap)
        confirm.press({ repeated: true, eventType: "repeat" })
      }
      expect(cleared()).toBe(0)
    }
  })

  test("a held key with no metadata never confirms at any repeat rate", () => {
    for (const gap of [16, 33, 60, 100, 150, 220, 299, 300, 301, 350, 400, 450, 700, 1000, 1500]) {
      const { confirm, clock, cleared } = setup()
      confirm.press()
      for (let step = 0; step < 20; step += 1) {
        clock.advance(gap)
        confirm.press()
      }
      expect(cleared()).toBe(0)
    }
  })

  test("a raw host confirms a quick second press after a quiet guard", () => {
    const { confirm, clock, changes, cleared } = setup()
    confirm.press()
    clock.advance(QUICK_WINDOW_MS)
    confirm.press()
    expect(confirm.armed()).toBe(true)
    expect(cleared()).toBe(0)
    clock.advance(GUARD_MS - 1)
    expect(cleared()).toBe(0)
    clock.advance(1)
    expect(cleared()).toBe(1)
    expect(confirm.armed()).toBe(false)
    expect(changes).toEqual([true, false])
  })

  test("a later isolated press re-arms instead of confirming", () => {
    const { confirm, clock, cleared } = setup()
    confirm.press()
    clock.advance(QUICK_WINDOW_MS + 1)
    confirm.press()
    expect(confirm.armed()).toBe(true)
    expect(cleared()).toBe(0)
    clock.advance(GUARD_MS + 10)
    expect(cleared()).toBe(0)
    confirm.press()
    expect(confirm.armed()).toBe(true)
    expect(cleared()).toBe(0)
    clock.advance(QUICK_WINDOW_MS)
    confirm.press()
    clock.advance(GUARD_MS)
    expect(cleared()).toBe(1)
  })

  test("a third press during the guard cancels the warning", () => {
    const { confirm, clock, changes, cleared } = setup()
    confirm.press()
    clock.advance(120)
    confirm.press()
    clock.advance(120)
    confirm.press()
    expect(confirm.armed()).toBe(false)
    expect(changes).toEqual([true, false])
    clock.advance(GUARD_MS + CONFIRM_MS)
    expect(cleared()).toBe(0)
  })

  test("disarm from idle leaves the warning untouched", () => {
    const { confirm, changes } = setup()
    confirm.disarm()
    expect(confirm.armed()).toBe(false)
    expect(changes).toEqual([])
  })

  test("disarm from armed cancels the expiry timer and the warning", () => {
    const { confirm, clock, changes, cleared } = setup()
    confirm.press()
    confirm.disarm()
    expect(confirm.armed()).toBe(false)
    expect(changes).toEqual([true, false])
    clock.advance(CONFIRM_MS + 100)
    expect(cleared()).toBe(0)
    confirm.press()
    expect(confirm.armed()).toBe(true)
  })

  test("disarm from the guard cancels the pending clear", () => {
    const { confirm, clock, changes, cleared } = setup()
    confirm.press()
    clock.advance(100)
    confirm.press()
    expect(confirm.armed()).toBe(true)
    confirm.disarm()
    expect(confirm.armed()).toBe(false)
    expect(changes).toEqual([true, false])
    clock.advance(GUARD_MS * 4)
    expect(cleared()).toBe(0)
    confirm.press()
    expect(confirm.armed()).toBe(true)
  })

  test("disarm clears a released arm so the next press re-arms", () => {
    const { confirm, clock, cleared } = setup()
    confirm.press()
    confirm.release()
    confirm.disarm()
    confirm.press()
    expect(confirm.armed()).toBe(true)
    expect(cleared()).toBe(0)
    clock.advance(QUICK_WINDOW_MS)
    confirm.press()
    expect(cleared()).toBe(0)
    clock.advance(GUARD_MS)
    expect(cleared()).toBe(1)
  })

  test("an empty thread neither arms nor clears", () => {
    const empty = setup(0)
    empty.confirm.press()
    expect(empty.confirm.armed()).toBe(false)
    empty.confirm.press()
    expect(empty.cleared()).toBe(0)
    empty.setCount(1)
    empty.confirm.press()
    expect(empty.confirm.armed()).toBe(true)
    empty.setCount(0)
    empty.confirm.release()
    empty.confirm.press()
    expect(empty.cleared()).toBe(0)
    expect(empty.confirm.armed()).toBe(false)
  })

  test("an empty thread stops the guard before it clears", () => {
    const { confirm, clock, changes, cleared, setCount } = setup()
    confirm.press()
    clock.advance(100)
    confirm.press()
    setCount(0)
    clock.advance(GUARD_MS)
    expect(cleared()).toBe(0)
    expect(confirm.armed()).toBe(false)
    expect(changes).toEqual([true, false])
  })

  test("a press on an emptied thread disarms the guard without clearing", () => {
    const { confirm, clock, changes, cleared, setCount } = setup()
    confirm.press()
    clock.advance(100)
    confirm.press()
    setCount(0)
    confirm.press()
    expect(confirm.armed()).toBe(false)
    expect(changes).toEqual([true, false])
    clock.advance(GUARD_MS)
    expect(cleared()).toBe(0)
  })

  test("the armed observer follows the warning through every transition", () => {
    const { confirm, clock, changes } = setup()
    confirm.press()
    clock.advance(100)
    confirm.press()
    clock.advance(GUARD_MS)
    expect(changes).toEqual([true, false])
  })
})
