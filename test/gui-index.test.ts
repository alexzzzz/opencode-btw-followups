import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test"

type ThreadDialogProps = {
  readonly onReasoning: () => void
  readonly close: () => void
  readonly onClosed: (draft: string, place: undefined) => void
}

const capturedDialogProps: { value: ThreadDialogProps | undefined } = { value: undefined }

mock.module("../src/gui/dialog.tsx", () => ({
  ThreadDialog(props: ThreadDialogProps) {
    capturedDialogProps.value = props
    return null
  },
}))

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

const waitFor = async (condition: () => boolean, timeoutMs = 1500) => {
  const deadline = Date.now() + timeoutMs
  while (!condition()) {
    if (Date.now() >= deadline) throw new Error("timed out waiting for condition")
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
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

type ServerOptions = {
  readonly pluginServer?: boolean
  readonly rpcGetFails?: boolean
  readonly eventSubscribeFails?: boolean
}

const createClient = (name: string, options: ServerOptions = {}) => {
  const hub = createEventHub()
  const logs = {
    generate: [] as Array<{ readonly sessionID: string; readonly prompt: string }>,
    sessionGet: [] as Array<{ readonly sessionID: string }>,
    modelList: [] as Array<unknown>,
    messageList: [] as Array<{ readonly sessionID: string }>,
    rpcGet: 0,
    rpcSet: [] as boolean[],
    subscribe: 0,
    subscribeSignals: [] as AbortSignal[],
  }
  const pending: PendingGenerate[] = []
  const client = {
    ...(options.pluginServer === true
      ? {
          rpc: () => ({
            async get() {
              logs.rpcGet += 1
              if (options.rpcGetFails === true) throw new Error(`${name} rpc down`)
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
      subscribe: ({ signal }: { readonly types: readonly string[]; readonly signal: AbortSignal }) => {
        logs.subscribe += 1
        logs.subscribeSignals.push(signal)
        if (options.eventSubscribeFails === true) {
          return (async function* (): AsyncGenerator<SessionEvent> {
            throw new Error(`${name} event stream down`)
          })()
        }
        return hub.subscribe({ types: ["session.deleted"], signal })
      },
    },
  }
  return { name, client, logs, hub, pending }
}

const createServer = (name: string, options: ServerOptions = {}) => {
  let current = createClient(name, options)
  return {
    name,
    get client() {
      return current.client
    },
    get logs() {
      return current.logs
    },
    get hub() {
      return current.hub
    },
    get pending() {
      return current.pending
    },
    replaceClient(next: ServerOptions = {}) {
      const previous = current
      current = createClient(name, {
        ...(options.pluginServer === true ? { pluginServer: true } : {}),
        ...next,
      })
      return { previous, next: current }
    },
  }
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
    get client() {
      return server.client
    },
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

const createHost = async (options: ServerOptions = {}) => {
  const builtin = createServer("builtin", { ...options, pluginServer: true })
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
    get client() {
      return builtin.client
    },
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

  test("re-reads the plugin and server clients after a built-in server restart while the dialog stays open", async () => {
    const host = await createHost({ rpcGetFails: true, eventSubscribeFails: true })
    cleanups.push(host.cleanup)
    const id = "ses_builtin"
    const key = "builtin\nses_builtin"
    const session = createSession(host.builtin, key, id)
    host.setCurrent(session)

    host.command("ask").run("before restart")
    await flush()

    const oldLogs = host.builtin.logs
    const oldPending = host.builtin.pending
    expect(host.dialogCount()).toBe(1)
    expect(oldLogs.generate).toHaveLength(1)
    expect(oldLogs.sessionGet.map((call) => call.sessionID)).toEqual([id])
    expect(oldLogs.modelList).toHaveLength(1)
    expect(oldLogs.messageList).toHaveLength(1)
    expect(oldLogs.subscribe).toBe(1)
    const oldSignal = oldLogs.subscribeSignals[0]
    expect(oldSignal?.aborted).toBe(false)
    const oldRpcBeforeRestart = oldLogs.rpcGet

    oldPending.shift()!.answer.resolve({ text: "old answer" })
    await flush()
    const oldMessagesBeforeRestart = oldLogs.messageList.length
    expect(oldSignal?.aborted).toBe(false)

    host.builtin.replaceClient()
    const newLogs = host.builtin.logs
    const newHub = host.builtin.hub
    const newPending = host.builtin.pending

    host.command("ask").run("after restart")
    await flush()

    expect(host.dialogCount()).toBe(1)
    expect(oldSignal?.aborted).toBe(true)
    expect(oldLogs.rpcGet).toBe(oldRpcBeforeRestart)
    expect(oldLogs.generate).toHaveLength(1)
    expect(newLogs.subscribe).toBe(1)
    expect(newHub.count()).toBe(1)
    expect(newLogs.rpcGet).toBe(1)
    expect(newLogs.generate).toHaveLength(1)
    expect(newLogs.generate[0]?.sessionID).toBe(id)

    const render = host.renderDialog()
    if (!render) throw new Error("no dialog render")
    const active = host.activeDialog()
    if (!active) throw new Error("no active dialog")
    render(active.handle)
    const props = capturedDialogProps.value
    if (!props) throw new Error("no dialog props")

    props.onReasoning()
    await flush()
    expect(newLogs.rpcSet).toEqual([true])
    expect(oldLogs.rpcSet).toEqual([])

    newPending.shift()!.answer.resolve({ text: "new answer" })
    await flush()
    expect(newLogs.messageList.length).toBeGreaterThan(0)
    expect(oldLogs.messageList).toHaveLength(oldMessagesBeforeRestart)

    props.close()
    props.onClosed("", undefined)
    await flush()
    host.command("ask").run()
    await flush()

    expect(host.dialogCount()).toBe(2)
    expect(newLogs.sessionGet.map((call) => call.sessionID)).toEqual([id])
    expect(newLogs.modelList).toHaveLength(1)
    expect(newLogs.messageList.length).toBeGreaterThanOrEqual(2)
    expect(oldLogs.sessionGet).toHaveLength(1)
    expect(oldLogs.modelList).toHaveLength(1)

    host.command("ask").run("pending when deleted")
    await flush()
    const pending = newPending.shift()!
    expect(pending.signal?.aborted).toBe(false)
    newHub.emit({ type: "session.deleted", data: { sessionID: id } })
    await flush()

    expect(pending.signal?.aborted).toBe(true)
    expect(host.pill(session)).toBeUndefined()

    await new Promise((resolve) => setTimeout(resolve, 1600))
    expect(oldLogs.subscribe).toBe(1)
  })

  test("refreshes model, counts and delete stream when the client is replaced while the window stays open", async () => {
    const host = await createHost({ rpcGetFails: true, eventSubscribeFails: true })
    cleanups.push(host.cleanup)
    const id = "ses_live_restart"
    const key = `builtin\n${id}`
    const session = createSession(host.builtin, key, id)
    host.setCurrent(session)

    host.command("ask").run("before restart")
    await flush()
    const oldLogs = host.builtin.logs
    const oldSignal = oldLogs.subscribeSignals[0]
    expect(host.dialogCount()).toBe(1)
    expect(oldLogs.subscribe).toBe(1)
    expect(oldLogs.modelList).toHaveLength(1)
    expect(oldLogs.messageList).toHaveLength(1)

    host.builtin.pending.shift()!.answer.resolve({ text: "old answer" })
    await flush()
    const oldModelCalls = oldLogs.modelList.length
    const oldMessageCalls = oldLogs.messageList.length

    host.builtin.replaceClient()
    const newLogs = host.builtin.logs
    const newHub = host.builtin.hub

    expect(newLogs.subscribe).toBe(0)
    expect(newLogs.modelList).toHaveLength(0)
    expect(newLogs.messageList).toHaveLength(0)

    await waitFor(() => newLogs.modelList.length > 0 && newLogs.messageList.length > 0)

    expect(host.dialogCount()).toBe(1)
    expect(oldSignal?.aborted).toBe(true)
    expect(oldLogs.subscribe).toBe(1)
    expect(oldLogs.modelList).toHaveLength(oldModelCalls)
    expect(oldLogs.messageList).toHaveLength(oldMessageCalls)
    expect(newLogs.subscribe).toBe(1)
    expect(newHub.count()).toBe(1)
    expect(newLogs.sessionGet.map((call) => call.sessionID)).toContain(id)
    expect(newLogs.modelList.length).toBeGreaterThan(0)
    expect(newLogs.messageList.length).toBeGreaterThan(0)

    host.command("ask").run("pending when deleted")
    await flush()
    const pending = host.builtin.pending.shift()!
    expect(newLogs.generate.map((call) => call.sessionID)).toEqual([id])
    expect(pending.signal?.aborted).toBe(false)
    newHub.emit({ type: "session.deleted", data: { sessionID: id } })
    await flush()

    expect(pending.signal?.aborted).toBe(true)
    expect(host.pill(session)).toBeUndefined()
  })

  test("keeps per-window state independent across two windows", async () => {
    const first = await createHost()
    const second = await createHost()
    cleanups.push(first.cleanup, second.cleanup)
    const id = "ses_shared"
    const key = "server-a\nses_shared"
    const firstSession = createSession(first.serverA, key, id)
    const secondSession = createSession(second.serverA, key, id)

    first.setCurrent(firstSession)
    second.setCurrent(secondSession)
    first.command("ask").run("question in the first window")
    second.command("ask").run("question in the second window")
    await flush()

    expect(first.dialogCount()).toBe(1)
    expect(second.dialogCount()).toBe(1)
    expect(first.serverA.logs.generate).toHaveLength(1)
    expect(second.serverA.logs.generate).toHaveLength(1)
    expect(first.serverA.logs.generate[0]?.prompt).toContain("first window")
    expect(second.serverA.logs.generate[0]?.prompt).toContain("second window")
    expect(first.pill(firstSession)).toBeUndefined()
    expect(second.pill(secondSession)).toBeUndefined()

    first.serverA.pending.shift()!.answer.resolve({ text: "answer in the first window" })
    await flush()
    expect(first.pill(firstSession)).toBeUndefined()
    expect(second.pill(secondSession)).toBeUndefined()
    const copyFirst = first.command("copy")
    expect(copyFirst.enabled).toBe(true)
    await copyFirst.run()
    expect(first.copied.at(-1)).toContain("question in the first window")
    expect(first.copied.at(-1)).toContain("answer in the first window")
    expect(first.copied.at(-1)).not.toContain("second window")
    expect(second.command("copy").enabled).toBe(false)

    second.serverA.hub.emit({ type: "session.deleted", data: { sessionID: id } })
    await flush()

    expect(second.activeDialog()).toBeUndefined()
    expect(second.pill(secondSession)).toBeUndefined()
    expect(first.activeDialog()).toBeDefined()
    expect(first.activeDialog()?.closed).toBe(false)
    expect(first.copied.at(-1)).toContain("answer in the first window")
  })
})
