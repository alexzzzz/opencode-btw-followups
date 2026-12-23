import { afterEach, beforeEach, describe, expect, test } from "bun:test"

const entry = (await import(new URL("../src/gui/index.tsx", import.meta.url).href)) as {
  readonly default: {
    readonly setup: (ctx: unknown) => (() => void | Promise<void>) | void
  }
}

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
  for (let i = 0; i < 30; i++) await Promise.resolve()
}

type SessionEvent = {
  readonly type: string
  readonly data: { readonly sessionID: string }
}

type Subscription = {
  readonly queue: SessionEvent[]
  closed: boolean
  wake?: (() => void) | undefined
}

const createEventHub = () => {
  const subscriptions = new Set<Subscription>()
  const subscribe = async function* ({
    signal,
  }: {
    readonly types: readonly string[]
    readonly signal: AbortSignal
  }): AsyncGenerator<SessionEvent> {
    const sub: Subscription = { queue: [], closed: false }
    subscriptions.add(sub)
    const abort = () => {
      sub.closed = true
      subscriptions.delete(sub)
      sub.wake?.()
    }
    if (signal.aborted) abort()
    else signal.addEventListener("abort", abort, { once: true })
    try {
      while (!sub.closed && !signal.aborted) {
        const next = sub.queue.shift()
        if (next !== undefined) {
          yield next
          continue
        }
        await new Promise<void>((resolve) => {
          sub.wake = () => {
            sub.wake = undefined
            resolve()
          }
        })
      }
    } finally {
      signal.removeEventListener("abort", abort)
      sub.closed = true
      subscriptions.delete(sub)
    }
  }
  return {
    subscribe,
    emit(event: SessionEvent) {
      for (const sub of [...subscriptions]) {
        sub.queue.push(event)
        sub.wake?.()
      }
    },
    count: () => subscriptions.size,
  }
}

type PendingGenerate = {
  readonly input: { readonly sessionID: string; readonly prompt: string }
  readonly signal: AbortSignal | undefined
  readonly answer: Deferred<{ readonly text: string }>
}

const createServer = (
  name: string,
  options: { readonly pluginServer?: boolean } = {},
) => {
  const hub = createEventHub()
  const logs = {
    generate: [] as Array<{ readonly sessionID: string; readonly prompt: string }>,
    sessionGet: [] as Array<{ readonly sessionID: string }>,
    modelList: [] as Array<unknown>,
    messageList: [] as Array<{ readonly sessionID: string }>,
    rpcGet: 0,
    rpcSet: [] as boolean[],
  }
  const pending: PendingGenerate[] = []
  const client = {
    ...(options.pluginServer === true
      ? {
          rpc: () => ({
            async get() {
              logs.rpcGet += 1
              return { enabled: false }
            },
            async set(input: { readonly enabled: boolean }) {
              logs.rpcSet.push(input.enabled)
              return { enabled: input.enabled }
            },
          }),
        }
      : {}),
    session: {
      async generate(
        input: { readonly sessionID: string; readonly prompt: string },
        requestOptions?: { readonly signal?: AbortSignal },
      ) {
        logs.generate.push({ sessionID: input.sessionID, prompt: input.prompt })
        const answer = deferred<{ readonly text: string }>()
        pending.push({ input, signal: requestOptions?.signal, answer })
        return answer.promise
      },
      async get(input: { readonly sessionID: string }) {
        logs.sessionGet.push({ sessionID: input.sessionID })
        return {
          model: { providerID: "provider", id: `${name}-model` },
          location: { directory: `/work/${name}` },
        }
      },
    },
    model: {
      async list(input?: unknown) {
        logs.modelList.push(input)
        return {
          data: [
            {
              providerID: "provider",
              modelID: `${name}-model`,
              name: `${name} model`,
              variants: [{ settings: { reasoningEffort: "low" } }],
            },
          ],
        }
      },
    },
    message: {
      async list(input: { readonly sessionID: string }) {
        logs.messageList.push({ sessionID: input.sessionID })
        return {
          data: [{ type: "user" }, { type: "assistant" }],
          cursor: { next: null },
        }
      },
    },
    event: {
      subscribe: ({ signal }: { readonly types: readonly string[]; readonly signal: AbortSignal }) =>
        hub.subscribe({ types: ["session.deleted"], signal }),
    },
  }
  return { name, client, logs, hub, pending }
}

const createSession = (
  server: { readonly name: string; readonly client: unknown },
  key: string,
  id: string,
) => ({
  key,
  id,
  tab: `tab-${key}`,
  server: {
    id: server.name,
    name: server.name,
    url: `http://${server.name}`,
    client: server.client,
    local: false,
    builtin: false,
    compatible: true,
    connected: true,
    data: {},
  },
  pending: false,
  location: { directory: `/work/${server.name}` },
  visit: {},
})

type RegisteredCommand = {
  readonly id: string
  readonly enabled?: boolean
  run(input?: string): void | false | Promise<void>
}

type RegisteredPill = {
  readonly id: string
  show(input: { readonly session: unknown }): { readonly label: string } | undefined
}

const createHost = async () => {
  const builtin = createServer("builtin", { pluginServer: true })
  const serverA = createServer("server-a")
  const serverB = createServer("server-b")
  const commands = new Map<string, () => RegisteredCommand>()
  const pills: RegisteredPill[] = []
  let current: ReturnType<typeof createSession> | undefined
  const copied: string[] = []
  const toasts: Array<{ readonly title: string }> = []
  let activeDialog:
    | { readonly handle: { close(): void }; closed: boolean }
    | undefined
  let renderDialog: ((dialog: { close(): void }) => unknown) | undefined
  let dialogSerial = 0

  const context = {
    id: "btw-followups",
    client: builtin.client,
    signal: new AbortController().signal,
    add(registry: { readonly id: string }, item: unknown) {
      if (registry.id === "command") {
        const factory = item as () => RegisteredCommand
        const command = factory()
        commands.set(command.id, factory)
      } else if (registry.id === "composer-pill") {
        pills.push(item as RegisteredPill)
      }
      return () => {}
    },
    sessions: {
      current: () => current,
    },
    dialogs: {
      open(render: (dialog: { close(): void }) => unknown) {
        const entry = {
          closed: false,
          handle: {
            close() {
              entry.closed = true
              if (activeDialog === entry) activeDialog = undefined
            },
          },
        }
        activeDialog = entry
        renderDialog = render
        dialogSerial += 1
        return entry.handle
      },
      active: () => activeDialog !== undefined,
    },
    system: {
      async copy(text: string) {
        copied.push(text)
      },
    },
    toast: {
      show(options: { readonly title: string }) {
        toasts.push({ title: options.title })
        return { dismiss() {} }
      },
    },
  }

  const cleanup = entry.default.setup(context)
  await flush()

  const command = (id: string) => {
    const factory = commands.get(id)
    if (!factory) throw new Error(`no command ${id}`)
    return factory()
  }
  const pill = (session: ReturnType<typeof createSession>) => {
    const handler = pills[0]
    if (!handler) throw new Error("no pill registered")
    return handler.show({ session })
  }

  return {
    builtin,
    serverA,
    serverB,
    commands,
    command,
    pill,
    copied,
    toasts,
    dialogCount: () => dialogSerial,
    renderDialog: () => renderDialog,
    activeDialog: () => activeDialog,
    setCurrent: (session: ReturnType<typeof createSession> | undefined) => {
      current = session
    },
    cleanup: () => {
      if (typeof cleanup === "function") cleanup()
    },
  }
}

describe("the Desktop entrypoint across servers", () => {
  const cleanups: Array<() => void> = []
  const originalWindow = (globalThis as { window?: unknown }).window

  beforeEach(() => {
    ;(globalThis as { window?: unknown }).window = {
      addEventListener() {},
      removeEventListener() {},
      getSelection() {
        return { toString: () => "" }
      },
    }
  })

  afterEach(() => {
    while (cleanups.length > 0) {
      const done = cleanups.pop()
      if (done) done()
    }
    ;(globalThis as { window?: unknown }).window = originalWindow
  })

  test("opens, asks, lists threads, shows pills and deletes by server and session key", async () => {
    const host = await createHost()
    cleanups.push(host.cleanup)
    const id = "ses_same"
    const keyA = "server-a\nses_same"
    const keyB = "server-b\nses_same"
    const sessionA = createSession(host.serverA, keyA, id)
    const sessionB = createSession(host.serverB, keyB, id)

    host.setCurrent(sessionA)
    host.command("ask").run("question A")
    await flush()

    expect(host.serverA.logs.generate).toHaveLength(1)
    expect(host.serverA.logs.generate[0]?.sessionID).toBe(id)
    expect(host.serverA.logs.generate[0]?.prompt).toContain("question A")
    expect(host.serverA.logs.sessionGet.map((call) => call.sessionID)).toEqual([id])
    expect(host.serverA.logs.messageList.map((call) => call.sessionID)).toEqual([id])
    expect(host.serverA.logs.modelList).toHaveLength(1)
    expect(host.dialogCount()).toBe(1)
    expect(host.builtin.logs.generate).toHaveLength(0)
    expect(host.builtin.logs.sessionGet).toHaveLength(0)
    expect(host.builtin.logs.messageList).toHaveLength(0)
    expect(host.builtin.logs.modelList).toHaveLength(0)
    expect(host.serverB.logs.generate).toHaveLength(0)
    expect(host.builtin.logs.rpcGet).toBeGreaterThan(0)

    host.setCurrent(sessionB)
    host.command("ask").run("question B")
    await flush()

    expect(host.serverB.logs.generate).toHaveLength(1)
    expect(host.serverB.logs.generate[0]?.sessionID).toBe(id)
    expect(host.serverB.logs.generate[0]?.prompt).toContain("question B")
    expect(host.serverB.logs.sessionGet.map((call) => call.sessionID)).toEqual([id])
    expect(host.serverB.logs.messageList.map((call) => call.sessionID)).toEqual([id])
    expect(host.serverB.logs.modelList).toHaveLength(1)
    expect(host.serverA.logs.generate).toHaveLength(1)
    expect(host.dialogCount()).toBe(2)

    expect(host.pill(sessionA)?.label).toBe("btw · thinking")
    expect(host.pill(sessionB)).toBeUndefined()

    const answerA = host.serverA.pending.shift()!
    const answerB = host.serverB.pending.shift()!
    answerA.answer.resolve({ text: "answer A" })
    await flush()
    answerB.answer.resolve({ text: "answer B" })
    await flush()

    const copyB = host.command("copy")
    expect(copyB.enabled).toBe(true)
    await copyB.run()
    expect(host.copied.at(-1)).toContain("question B")
    expect(host.copied.at(-1)).toContain("answer B")
    expect(host.copied.at(-1)).not.toContain("question A")

    host.setCurrent(sessionA)
    host.command("ask").run()
    await flush()
    const copyA = host.command("copy")
    expect(copyA.enabled).toBe(true)
    await copyA.run()
    expect(host.copied.at(-1)).toContain("question A")
    expect(host.copied.at(-1)).toContain("answer A")
    expect(host.copied.at(-1)).not.toContain("question B")

    host.command("ask").run("question A again")
    await flush()
    expect(host.serverA.pending).toHaveLength(1)
    expect(host.serverA.hub.count()).toBeGreaterThan(0)
    expect(host.serverB.hub.count()).toBeGreaterThan(0)

    host.serverA.hub.emit({ type: "session.deleted", data: { sessionID: id } })
    await flush()

    expect(host.serverA.pending[0]?.signal?.aborted).toBe(true)
    expect(host.pill(sessionA)).toBeUndefined()
    expect(host.builtin.logs.rpcSet).toEqual([])

    host.setCurrent(sessionA)
    expect(host.command("copy").enabled).toBe(false)
    host.setCurrent(sessionB)
    expect(host.pill(sessionB)).toBeUndefined()
    const copyAfterDelete = host.command("copy")
    expect(copyAfterDelete.enabled).toBe(true)
    await copyAfterDelete.run()
    expect(host.copied.at(-1)).toContain("question B")
    expect(host.copied.at(-1)).toContain("answer B")
    expect(host.serverA.logs.generate).toHaveLength(2)
    expect(host.serverB.logs.generate).toHaveLength(1)
  })

  test("raises the window for the answering session by key after another same-id session is deleted", async () => {
    const host = await createHost()
    cleanups.push(host.cleanup)
    const id = "ses_same"
    const keyA = "server-a\nses_same"
    const keyB = "server-b\nses_same"
    const sessionA = createSession(host.serverA, keyA, id)
    const sessionB = createSession(host.serverB, keyB, id)

    host.setCurrent(sessionA)
    host.command("ask").run("question kept on A")
    await flush()
    expect(host.dialogCount()).toBe(1)

    host.setCurrent(sessionB)
    host.command("ask").run("question deleted on B")
    await flush()
    expect(host.dialogCount()).toBe(2)

    const onB = host.serverB.pending.shift()!
    const onA = host.serverA.pending.shift()!
    host.serverB.hub.emit({ type: "session.deleted", data: { sessionID: id } })
    await flush()

    expect(onB.signal?.aborted).toBe(true)
    expect(onA.signal?.aborted).toBe(false)
    expect(host.activeDialog()).toBeUndefined()
    expect(host.pill(sessionB)).toBeUndefined()

    host.setCurrent(sessionA)
    onA.answer.resolve({ text: "answer kept on A" })
    await flush()

    expect(host.dialogCount()).toBe(3)
    expect(host.activeDialog()).toBeDefined()
    expect(host.pill(sessionA)).toBeUndefined()
    const copy = host.command("copy")
    expect(copy.enabled).toBe(true)
    await copy.run()
    expect(host.copied.at(-1)).toContain("question kept on A")
    expect(host.copied.at(-1)).toContain("answer kept on A")
  })
})
