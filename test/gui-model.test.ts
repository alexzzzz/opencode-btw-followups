import { describe, expect, test } from "bun:test"
import {
  createSpokenCountTracker,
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

  const pages = (
    entries: readonly {
      readonly types: readonly string[]
      readonly next?: string | null
    }[],
  ): GuiMessageClient => {
    let index = 0
    return {
      message: {
        list: async () => {
          const page = entries[Math.min(index, entries.length - 1)]!
          index += 1
          return {
            data: page.types.map((type) => ({ type })),
            ...(page.next === undefined ? {} : { cursor: { next: page.next } }),
          }
        },
      },
    }
  }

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

  test("counts across multiple pages past 1000 messages", async () => {
    const firstPage = Array.from({ length: 1000 }, () => "user")
    const result = await readSpokenCount(
      pages([
        { types: firstPage, next: "page-2" },
        { types: ["assistant", "idle", "assistant"], next: null },
      ]),
      "ses_a",
    )
    expect(result).toBe(1002)
  })

  test("follows the next cursor and stops at cursor exhaustion", async () => {
    const seen: Array<{ readonly cursor: string | undefined; readonly limit: number | undefined }> = []
    const client: GuiMessageClient = {
      message: {
        list: async (input) => {
          seen.push({ cursor: input.cursor, limit: input.limit })
          if (input.cursor === undefined) {
            return {
              data: [{ type: "user" }],
              cursor: { next: "page-2" },
            }
          }
          if (input.cursor === "page-2") {
            return {
              data: [{ type: "assistant" }],
              cursor: { next: "page-3" },
            }
          }
          return { data: [{ type: "user" }], cursor: { next: null } }
        },
      },
    }
    expect(await readSpokenCount(client, "ses_a")).toBe(3)
    expect(seen.map((entry) => entry.cursor)).toEqual([undefined, "page-2", "page-3"])
    expect(seen.every((entry) => entry.limit === 1000)).toBe(true)
  })

  test("an exact page boundary with no next cursor is counted once", async () => {
    let calls = 0
    const client: GuiMessageClient = {
      message: {
        list: async () => {
          calls += 1
          return {
            data: Array.from({ length: 1000 }, () => ({ type: "user" })),
            cursor: { next: null },
          }
        },
      },
    }
    expect(await readSpokenCount(client, "ses_a")).toBe(1000)
    expect(calls).toBe(1)
  })

  test("an empty session has a count of zero", async () => {
    expect(await readSpokenCount(pages([{ types: [], next: null }]), "ses_a")).toBe(0)
  })

  test("a failure on a later page leaves the count unknown", async () => {
    const client: GuiMessageClient = {
      message: {
        list: async (input) => {
          if (input.cursor === undefined) {
            return {
              data: [{ type: "user" }, { type: "assistant" }],
              cursor: { next: "page-2" },
            }
          }
          throw new Error("page failed")
        },
      },
    }
    expect(await readSpokenCount(client, "ses_a")).toBeUndefined()
  })

  test("a repeated pagination cursor leaves the count unknown", async () => {
    let calls = 0
    const client: GuiMessageClient = {
      message: {
        list: async () => {
          calls += 1
          return {
            data: [{ type: "user" }],
            cursor: { next: "page-2" },
          }
        },
      },
    }
    expect(await readSpokenCount(client, "ses_a")).toBeUndefined()
    expect(calls).toBe(2)
  })
})

describe("the GUI spoken count tracker", () => {
  type Page = {
    readonly data: readonly { readonly type: string }[]
    readonly cursor: { readonly next?: string | null }
  }

  const deferred = <Value,>() => {
    let resolve!: (value: Value) => void
    const promise = new Promise<Value>((done) => {
      resolve = done
    })
    return { promise, resolve }
  }

  const page = (types: readonly string[]): Page => ({
    data: types.map((type) => ({ type })),
    cursor: { next: null },
  })

  test("keeps the previous count on a failed refresh and recovers later", async () => {
    let outcome: "ok" | "fail" = "ok"
    let types: readonly string[] = ["user", "assistant"]
    const published: Array<ReadonlyMap<string, number>> = []
    const tracker = createSpokenCountTracker(
      (sessionKey) => ({
        sessionID: sessionKey,
        client: {
          message: {
            list: async () => {
              if (outcome === "fail") throw new Error("offline")
              return page(types)
            },
          },
        },
      }),
      (counts) => published.push(counts),
    )

    await tracker.refresh("ses_a")
    expect(tracker.read("ses_a")).toBe(2)
    expect(published).toHaveLength(1)

    await tracker.refresh("ses_a")
    expect(tracker.read("ses_a")).toBe(2)
    expect(published).toHaveLength(1)

    outcome = "fail"
    await tracker.refresh("ses_a")
    expect(tracker.read("ses_a")).toBe(2)
    expect(published).toHaveLength(1)

    outcome = "ok"
    types = ["user", "assistant", "assistant"]
    await tracker.refresh("ses_a")
    expect(tracker.read("ses_a")).toBe(3)
    expect(published).toHaveLength(2)
  })

  test("ignores an older refresh that finishes after a newer one", async () => {
    const pending: Array<ReturnType<typeof deferred<Page>>> = []
    const tracker = createSpokenCountTracker(
      (sessionKey) => ({
        sessionID: sessionKey,
        client: {
          message: {
            list: (() => {
              const request = deferred<Page>()
              pending.push(request)
              return request.promise
            }) as unknown as GuiMessageClient["message"]["list"],
          },
        },
      }),
      () => {},
    )

    const older = tracker.refresh("ses_a")
    const newer = tracker.refresh("ses_a")
    pending[1]!.resolve(page(["user", "assistant"]))
    await newer
    expect(tracker.read("ses_a")).toBe(2)

    pending[0]!.resolve(page(["user"]))
    await older
    expect(tracker.read("ses_a")).toBe(2)
  })

  test("forgetting a session removes only its count and ignores a late result", async () => {
    const pending: Array<{
      readonly sessionID: string
      readonly request: ReturnType<typeof deferred<Page>>
    }> = []
    const published: Array<ReadonlyMap<string, number>> = []
    const tracker = createSpokenCountTracker(
      (sessionKey) => ({
        sessionID: sessionKey,
        client: {
          message: {
            list: ((input: { readonly sessionID: string }) => {
              const request = deferred<Page>()
              pending.push({ sessionID: input.sessionID, request })
              return request.promise
            }) as unknown as GuiMessageClient["message"]["list"],
          },
        },
      }),
      (counts) => published.push(counts),
    )

    const firstA = tracker.refresh("ses_a")
    const firstB = tracker.refresh("ses_b")
    pending.find((entry) => entry.sessionID === "ses_a")!.request.resolve(
      page(["user", "assistant"]),
    )
    pending.find((entry) => entry.sessionID === "ses_b")!.request.resolve(
      page(["user", "assistant", "user", "assistant", "assistant"]),
    )
    await Promise.all([firstA, firstB])
    expect(tracker.read("ses_a")).toBe(2)
    expect(tracker.read("ses_b")).toBe(5)

    const lateA = tracker.refresh("ses_a")
    tracker.forget("ses_a")
    expect(tracker.read("ses_a")).toBeUndefined()
    expect(tracker.read("ses_b")).toBe(5)
    expect(published.at(-1)?.has("ses_a")).toBe(false)
    expect(published.at(-1)?.get("ses_b")).toBe(5)

    const late = pending.at(-1)!
    expect(late.sessionID).toBe("ses_a")
    late.request.resolve(page(["user", "user", "user"]))
    await lateA
    expect(tracker.read("ses_a")).toBeUndefined()
    expect(tracker.read("ses_b")).toBe(5)
    expect(published.at(-1)?.has("ses_a")).toBe(false)
  })
})
