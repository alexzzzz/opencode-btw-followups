import { describe, expect, test } from "bun:test"
import { createReasoningSettings } from "../src/reasoning-settings.ts"

type Deferred<T> = {
  readonly promise: Promise<T>
  readonly resolve: (value: T) => void
  readonly reject: (error: unknown) => void
}

const deferred = <T,>(): Deferred<T> => {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

type WriteCall = {
  readonly enabled: boolean
  readonly call: Deferred<boolean | undefined>
}

const setup = (read: Promise<boolean | undefined>) => {
  const writes: WriteCall[] = []
  const changes: boolean[] = []
  const settings = createReasoningSettings({
    read: () => read,
    write(enabled) {
      const call = deferred<boolean | undefined>()
      writes.push({ enabled, call })
      return call.promise
    },
    onChange: (enabled) => changes.push(enabled),
  })
  return { settings, writes, changes }
}

describe("the reasoning setting controller", () => {
  test("a stored-on setting wins over a generation requested while the load is in flight", async () => {
    const read = deferred<boolean | undefined>()
    const { settings, writes, changes } = setup(read.promise)

    let prepared: boolean | undefined
    const ready = settings.prepare().then((value) => {
      prepared = value
    })
    await flush()
    expect(prepared).toBeUndefined()
    expect(writes).toEqual([])

    read.resolve(true)
    await ready
    expect(prepared).toBe(true)
    expect(writes).toEqual([])
    expect(changes).toEqual([true])
  })

  test("a missing stored setting starts off without a write", async () => {
    const read = deferred<boolean | undefined>()
    const { settings, writes, changes } = setup(read.promise)

    const ready = settings.prepare()
    read.resolve(undefined)

    expect(await ready).toBe(false)
    expect(writes).toEqual([])
    expect(changes).toEqual([])
  })

  test("a toggle made before the load completes wins over the late response", async () => {
    const read = deferred<boolean | undefined>()
    const { settings, writes, changes } = setup(read.promise)

    const toggled = settings.toggle()
    expect(changes).toEqual([true])
    await flush()
    expect(writes).toEqual([])

    read.resolve(false)
    await flush()
    expect(writes.map((entry) => entry.enabled)).toEqual([true])
    expect(changes).toEqual([true])

    writes[0]!.call.resolve(true)
    await toggled
    expect(changes).toEqual([true])
  })

  test("rapid toggles write in order and the last toggle wins", async () => {
    const read = deferred<boolean | undefined>()
    const { settings, writes, changes } = setup(read.promise)
    read.resolve(false)
    await flush()

    const first = settings.toggle()
    expect(changes).toEqual([true])
    await flush()
    expect(writes.map((entry) => entry.enabled)).toEqual([true])

    const second = settings.toggle()
    expect(changes).toEqual([true, false])
    await flush()
    expect(writes.map((entry) => entry.enabled)).toEqual([true])

    writes[0]!.call.resolve(true)
    await flush()
    expect(writes.map((entry) => entry.enabled)).toEqual([true, false])
    expect(changes).toEqual([true, false])

    writes[1]!.call.resolve(false)
    await Promise.all([first, second])
    expect(await settings.prepare()).toBe(false)
    expect(changes).toEqual([true, false])
  })

  test("a rejected write rolls back and leaves the next write usable", async () => {
    const read = deferred<boolean | undefined>()
    const { settings, writes, changes } = setup(read.promise)
    read.resolve(false)
    await flush()

    const failed = settings.toggle()
    expect(changes).toEqual([true])
    await flush()
    writes[0]!.call.reject(new Error("disk full"))
    await failed
    expect(changes).toEqual([true, false])

    const retried = settings.toggle()
    expect(changes).toEqual([true, false, true])
    await flush()
    expect(writes.map((entry) => entry.enabled)).toEqual([true, true])
    writes[1]!.call.resolve(true)
    await retried
    expect(await settings.prepare()).toBe(true)
    expect(changes).toEqual([true, false, true])
  })

  test("a generation waits for a pending write", async () => {
    const read = deferred<boolean | undefined>()
    const { settings, writes, changes } = setup(read.promise)
    read.resolve(false)
    await flush()

    const toggled = settings.toggle()
    await flush()
    expect(writes).toHaveLength(1)

    let prepared: boolean | undefined
    let done = false
    const ready = settings.prepare().then((value) => {
      done = true
      prepared = value
    })
    await flush()
    expect(done).toBe(false)

    writes[0]!.call.resolve(true)
    await ready
    await toggled
    expect(done).toBe(true)
    expect(prepared).toBe(true)
    expect(changes).toEqual([true])
  })
})
