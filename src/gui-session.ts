import {
  readSessionModel,
  type GuiClientResolver,
  type GuiModelClient,
  type GuiSessionModel,
} from "./gui-model.ts"

export type GuiSessionEvent = {
  readonly type: string
  readonly data: { readonly sessionID: string }
}

export type GuiEventClient = {
  readonly event: {
    readonly subscribe: (input: {
      readonly types: readonly string[]
      readonly signal: AbortSignal
    }) => AsyncIterable<GuiSessionEvent>
  }
}

export type ModelRefresher = {
  readonly refresh: (sessionID: string) => Promise<void>
}

export const createModelRefresher = (
  resolve: GuiClientResolver<GuiModelClient>,
  publish: (model: GuiSessionModel) => void,
): ModelRefresher => {
  let request = 0
  return {
    async refresh(sessionKey) {
      const seq = ++request
      const target = resolve(sessionKey)
      if (!target) return
      const result = await readSessionModel(target.client, target.sessionID)
      if (seq !== request) return
      publish(result)
    },
  }
}

export type SessionDeleteStream = {
  readonly onDeleted: (handler: (sessionID: string) => void) => () => void
  readonly stop: () => void
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      signal.removeEventListener("abort", finish)
      resolve()
    }
    const timer = setTimeout(finish, ms)
    signal.addEventListener("abort", finish, { once: true })
  })

export const createSessionDeleteStream = (
  client: GuiEventClient,
  retryMs = 1500,
): SessionDeleteStream => {
  const handlers = new Set<(sessionID: string) => void>()
  const stopWatch = new AbortController()
  const dispatch = (sessionID: string) => {
    for (const handler of [...handlers]) handler(sessionID)
  }
  void (async () => {
    while (!stopWatch.signal.aborted) {
      try {
        for await (const event of client.event.subscribe({
          types: ["session.deleted"],
          signal: stopWatch.signal,
        })) {
          if (stopWatch.signal.aborted) break
          if (event.type !== "session.deleted") continue
          dispatch(event.data.sessionID)
        }
      } catch {}
      if (stopWatch.signal.aborted) break
      await sleep(retryMs, stopWatch.signal)
    }
  })()
  return {
    onDeleted(handler) {
      handlers.add(handler)
      return () => {
        handlers.delete(handler)
      }
    },
    stop() {
      stopWatch.abort()
      handlers.clear()
    },
  }
}
