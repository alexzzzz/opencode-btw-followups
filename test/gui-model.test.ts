import { describe, expect, test } from "bun:test"
import {
  readSessionModel,
  readSpokenCount,
  type GuiMessageClient,
  type GuiModelClient,
  type GuiModelInfo,
  type GuiSessionInfo,
} from "../src/gui-model.ts"
import { reasoningOptions } from "../src/reasoning.ts"

const reduced: GuiModelInfo = {
  providerID: "opencode",
  modelID: "deepseek-v4.1-flash-free",
  name: "DeepSeek V4.1 Flash Free",
  package: "@opencode/ai/providers/openai-compatible",
  variants: [
    { settings: { reasoningEffort: "low" } },
    { settings: { reasoningEffort: "high" } },
  ],
}

const other: GuiModelInfo = {
  providerID: "other",
  modelID: "other-model",
  name: "Other",
}

const session = (overrides: Partial<GuiSessionInfo> = {}): GuiSessionInfo => ({
  model: { providerID: "opencode", id: "deepseek-v4.1-flash-free" },
  location: { directory: "/work/project" },
  ...overrides,
})

const client = (options: {
  readonly read?: () => Promise<GuiSessionInfo>
  readonly list?: (location?: { readonly directory?: string }) => Promise<{
    readonly data?: readonly GuiModelInfo[]
  } | undefined>
}): GuiModelClient => ({
  session: {
    get: options.read ?? (async () => session()),
  },
  model: {
    list: (input) => (options.list ?? (async () => ({ data: [other] })))(input?.location),
  },
})

describe("the GUI session model lookup", () => {
  test("reads the model from the session's own location catalogue", async () => {
    const seen: Array<string | undefined> = []
    const result = await readSessionModel(
      client({
        list: async (location) => {
          seen.push(location?.directory)
          return { data: location?.directory === "/work/project" ? [reduced] : [other] }
        },
      }),
      "ses_a",
    )
    expect(seen).toEqual(["/work/project"])
    expect(result.name).toBe("DeepSeek V4.1 Flash Free")
    expect(reasoningOptions(result.entry!, false)).toEqual({
      state: "reduced",
      options: { reasoningEffort: "low" },
      level: "low",
    })
  })

  test("a location catalogue that lacks the model does not fall back to the default one", async () => {
    const seen: Array<string | undefined> = []
    const result = await readSessionModel(
      client({
        list: async (location) => {
          seen.push(location?.directory)
          return { data: location?.directory === "/work/project" ? [] : [reduced] }
        },
      }),
      "ses_a",
    )
    expect(seen).toEqual(["/work/project"])
    expect(result.entry).toBeUndefined()
    expect(result.name).toBe("deepseek-v4.1-flash-free")
  })

  test("a rejected location catalogue falls back to the default catalogue", async () => {
    const seen: Array<string | undefined> = []
    const result = await readSessionModel(
      client({
        list: async (location) => {
          seen.push(location?.directory)
          if (location) throw new Error("location unavailable")
          return { data: [reduced] }
        },
      }),
      "ses_a",
    )
    expect(seen).toEqual(["/work/project", undefined])
    expect(result.name).toBe("DeepSeek V4.1 Flash Free")
  })

  test("a session without a location reads the default catalogue", async () => {
    const seen: Array<string | undefined> = []
    const result = await readSessionModel(
      client({
        read: async () => session({ location: undefined }),
        list: async (location) => {
          seen.push(location?.directory)
          return { data: [reduced] }
        },
      }),
      "ses_a",
    )
    expect(seen).toEqual([undefined])
    expect(result.name).toBe("DeepSeek V4.1 Flash Free")
  })

  test("a failed session lookup has no model", async () => {
    const result = await readSessionModel(
      client({
        read: async () => {
          throw new Error("session gone")
        },
      }),
      "ses_a",
    )
    expect(result).toEqual({ entry: undefined, name: undefined })
  })

  test("a session without a model has no model", async () => {
    const result = await readSessionModel(
      client({ read: async () => session({ model: undefined }) }),
      "ses_a",
    )
    expect(result).toEqual({ entry: undefined, name: undefined })
  })
})

describe("the GUI spoken count", () => {
  const messages = (types: readonly string[]): GuiMessageClient => ({
    message: {
      list: async () => ({ data: types.map((type) => ({ type })) }),
    },
  })

  test("counts only user and assistant messages", async () => {
    expect(await readSpokenCount(messages(["user", "assistant", "idle", "system"]), "ses_a")).toBe(2)
  })

  test("a failed message list leaves the count unknown", async () => {
    const failing: GuiMessageClient = {
      message: {
        list: async () => {
          throw new Error("offline")
        },
      },
    }
    expect(await readSpokenCount(failing, "ses_a")).toBeUndefined()
  })
})
