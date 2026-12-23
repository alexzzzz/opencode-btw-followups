import { modelEntry, type ModelLocation, type ReasoningModel } from "./reasoning.ts"

export type GuiModelInfo = {
  readonly providerID: string
  readonly modelID: string
  readonly name?: string
  readonly package?: string
  readonly compatibility?: unknown
  readonly variants?: readonly { readonly settings?: unknown }[]
}

export type GuiSessionInfo = {
  readonly model?: { readonly providerID: string; readonly id: string } | undefined
  readonly location?: { readonly directory: string } | undefined
}

export type GuiModelClient = {
  readonly session: {
    readonly get: (input: { readonly sessionID: string }) => Promise<GuiSessionInfo>
  }
  readonly model: {
    readonly list: (
      input?: { readonly location?: { readonly directory?: string } },
    ) => Promise<{ readonly data?: readonly GuiModelInfo[] } | undefined>
  }
}

export type GuiSessionModel = {
  readonly entry: ReasoningModel | undefined
  readonly name: string | undefined
}

export type GuiMessageClient = {
  readonly message: {
    readonly list: (input: {
      readonly sessionID: string
      readonly limit?: number
      readonly cursor?: string
    }) => Promise<{
      readonly data: readonly { readonly type: string }[]
      readonly cursor?: {
        readonly previous?: string | null
        readonly next?: string | null
      } | undefined
    }>
  }
}

const toReasoningModel = (info: GuiModelInfo): ReasoningModel => ({
  providerID: info.providerID,
  modelID: info.modelID,
  ...(info.name === undefined ? {} : { name: info.name }),
  ...(info.package === undefined ? {} : { package: info.package }),
  ...(info.compatibility === undefined
    ? {}
    : { compatibility: info.compatibility as Record<string, unknown> }),
  ...(info.variants === undefined
    ? {}
    : {
        variants: info.variants.map((variant) =>
          variant.settings === undefined
            ? {}
            : { settings: variant.settings as Record<string, unknown> },
        ),
      }),
})

export const readSessionModel = async (
  client: GuiModelClient,
  sessionID: string,
): Promise<GuiSessionModel> => {
  let session: GuiSessionInfo | undefined
  try {
    session = await client.session.get({ sessionID })
  } catch {
    session = undefined
  }
  const ref = session?.model
  if (!ref) return { entry: undefined, name: undefined }
  const directory = session?.location?.directory
  const location: ModelLocation | undefined =
    directory === undefined ? undefined : { directory }
  const catalogue = async (where?: ModelLocation) => {
    try {
      const result = await client.model.list(where === undefined ? undefined : { location: where })
      if (!result || !Array.isArray(result.data)) return undefined
      return result.data.map(toReasoningModel)
    } catch {
      return undefined
    }
  }
  let models = location === undefined ? undefined : await catalogue(location)
  if (models === undefined) models = await catalogue()
  const entry = modelEntry({ providerID: ref.providerID, modelID: ref.id }, models)
  return { entry, name: entry?.name ?? ref.id }
}

export const readSpokenCount = async (
  client: GuiMessageClient,
  sessionID: string,
): Promise<number | undefined> => {
  try {
    let count = 0
    const seen = new Set<string>()
    let cursor: string | undefined
    while (true) {
      const result = await client.message.list({
        sessionID,
        limit: 1000,
        ...(cursor === undefined ? {} : { cursor }),
      })
      if (!result || !Array.isArray(result.data)) return undefined
      count += result.data.filter(
        (message) => message.type === "user" || message.type === "assistant",
      ).length
      const next = result.cursor?.next
      if (next === undefined || next === null || next === "") return count
      if (typeof next !== "string" || seen.has(next)) return undefined
      seen.add(next)
      cursor = next
    }
  } catch {
    return undefined
  }
}

export type GuiClientTarget<Client> = {
  readonly sessionID: string
  readonly client: Client
}

export type GuiClientResolver<Client> = (
  sessionKey: string,
) => GuiClientTarget<Client> | undefined

export type SpokenCountTracker = {
  readonly read: (sessionKey: string) => number | undefined
  readonly refresh: (sessionKey: string) => Promise<void>
  readonly forget: (sessionKey: string) => void
}

export const createSpokenCountTracker = (
  resolve: GuiClientResolver<GuiMessageClient>,
  publish: (counts: ReadonlyMap<string, number>) => void,
): SpokenCountTracker => {
  let counts: ReadonlyMap<string, number> = new Map()
  const requests = new Map<string, number>()
  let nextRequest = 0
  return {
    read: (sessionKey) => counts.get(sessionKey),
    async refresh(sessionKey) {
      const seq = ++nextRequest
      requests.set(sessionKey, seq)
      const target = resolve(sessionKey)
      if (!target) return
      const count = await readSpokenCount(target.client, target.sessionID)
      if (seq !== requests.get(sessionKey)) return
      if (count === undefined) return
      if (counts.get(sessionKey) === count) return
      const next = new Map(counts)
      next.set(sessionKey, count)
      counts = next
      publish(counts)
    },
    forget(sessionKey) {
      requests.delete(sessionKey)
      if (!counts.has(sessionKey)) return
      const next = new Map(counts)
      next.delete(sessionKey)
      counts = next
      publish(counts)
    },
  }
}
