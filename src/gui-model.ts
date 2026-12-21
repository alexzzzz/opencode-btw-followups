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
    }) => Promise<{ readonly data: readonly { readonly type: string }[] }>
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
    const result = await client.message.list({ sessionID, limit: 1000 })
    if (!result || !Array.isArray(result.data)) return undefined
    return result.data.filter(
      (message) => message.type === "user" || message.type === "assistant",
    ).length
  } catch {
    return undefined
  }
}
