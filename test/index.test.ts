import { describe, expect, test } from "bun:test"
import plugin from "../src/index.ts"
import { MARKER } from "../src/prompt.ts"
import type { ReasoningModel } from "../src/reasoning.ts"

type ModelRef = {
  readonly providerID: string
  readonly id: string
}

type Message = {
  readonly role: "user" | "assistant"
  readonly content: readonly { readonly type: "text"; readonly text: string }[]
}

type GenerateInput = {
  readonly model: ModelRef
  readonly messages: readonly Message[]
  options: Record<string, unknown>
}

type GenerateHook = (input: GenerateInput) => Promise<void> | void

const reduced: ReasoningModel = {
  providerID: "opencode",
  modelID: "deepseek-v4.1-flash-free",
  package: "@opencode/ai/providers/openai-compatible",
  variants: [
    { settings: { reasoningEffort: "low" } },
    { settings: { reasoningEffort: "high" } },
    { settings: { reasoningEffort: "max" } },
  ],
}

const offModel: ReasoningModel = {
  providerID: "opencode",
  modelID: "hy4-flash-free",
  package: "@opencode/ai/providers/openai-compatible",
  variants: [
    { settings: { reasoningEffort: "none" } },
    { settings: { reasoningEffort: "high" } },
  ],
}

const unsupportedModel: ReasoningModel = {
  providerID: "mystery",
  modelID: "mystery-1",
}

const ref = (modelID: string): ModelRef => ({ providerID: "opencode", id: modelID })

const sideQuestion = (text = "What does this function do?"): Message => ({
  role: "user",
  content: [{ type: "text", text: `${MARKER}\n\nQuestion: ${text}` }],
})

const ordinaryMessage = (text = "Please fix the build."): Message => ({
  role: "user",
  content: [{ type: "text", text }],
})

type SessionHost = {
  readonly directory: string
  readonly catalogue: readonly ReasoningModel[]
  readonly fails?: boolean
}

type RpcHandlers = {
  get: (input: Record<string, never>) => Promise<{ enabled: boolean }>
  set: (input: { enabled: boolean }) => Promise<{ enabled: boolean }>
}

type Probe = {
  rpc?: RpcHandlers
  storageGet?: () => Promise<unknown>
  storageSet?: (value: unknown) => Promise<void>
  modelList?: (
    input?: ModelListInput,
  ) => Promise<{ readonly data: readonly ReasoningModel[] } | undefined>
}

type ModelListInput = { readonly location?: { readonly directory?: string } }

const setup = async (
  stored: unknown,
  catalogue: readonly ReasoningModel[],
  host?: SessionHost,
  probe?: Probe,
) => {
  let hook: GenerateHook | undefined
  const context = {
    storage: {
      get: async () => (probe?.storageGet ? probe.storageGet() : stored),
      set: async (_key: unknown, value: unknown) => {
        await probe?.storageSet?.(value)
      },
    },
    rpc: {
      register: async (_contract: unknown, handlers: RpcHandlers) => {
        if (probe) probe.rpc = handlers
        return { dispose: async () => {} }
      },
    },
    session: {
      get: async () => {
        if (host?.fails) throw new Error("the session is gone")
        return { location: { directory: host?.directory ?? "/default" } }
      },
      hook: async (_name: string, callback: GenerateHook) => {
        hook = callback
        return { dispose: async () => {} }
      },
    },
    model: {
      list: async (input?: ModelListInput) => {
        if (probe?.modelList) return probe.modelList(input)
        return {
          data:
            host !== undefined && input?.location?.directory === host.directory
              ? host.catalogue
              : catalogue,
        }
      },
    },
  }
  await plugin.setup(context as unknown as Parameters<typeof plugin.setup>[0])
  if (!hook) throw new Error("setup registered no generate hook")
  return hook
}

const optionsAfter = async (
  hook: GenerateHook,
  input: { readonly model: ModelRef; readonly messages: readonly Message[] },
) => {
  const options: Record<string, unknown> = { temperature: 0.2 }
  await hook({ ...input, options })
  return options
}

const reasoningOff = { enabled: false }
const reasoningOn = { enabled: true }

describe("the generate hook applies side-question reasoning", () => {
  test("a reduced catalogue level is applied", async () => {
    const hook = await setup(reasoningOff, [reduced])
    expect(
      await optionsAfter(hook, {
        model: ref("deepseek-v4.1-flash-free"),
        messages: [sideQuestion()],
      }),
    ).toEqual({ temperature: 0.2, reasoningEffort: "low" })
  })

  test("a reduced level is applied from the session's own catalogue", async () => {
    const hook = await setup(reasoningOff, [], {
      directory: "/work/project",
      catalogue: [reduced],
    })
    expect(
      await optionsAfter(hook, {
        model: ref("deepseek-v4.1-flash-free"),
        messages: [sideQuestion()],
      }),
    ).toEqual({ temperature: 0.2, reasoningEffort: "low" })
  })

  test("a missing session falls back to the default catalogue", async () => {
    const hook = await setup(reasoningOff, [reduced], {
      directory: "/work/project",
      catalogue: [],
      fails: true,
    })
    expect(
      await optionsAfter(hook, {
        model: ref("deepseek-v4.1-flash-free"),
        messages: [sideQuestion()],
      }),
    ).toEqual({ temperature: 0.2, reasoningEffort: "low" })
  })

  test("a rejected location catalogue lookup falls back to the default catalogue", async () => {
    const hook = await setup(reasoningOff, [reduced], undefined, {
      modelList: async (input) => {
        if (input?.location) throw new Error("the location catalogue is unavailable")
        return { data: [reduced] }
      },
    })
    expect(
      await optionsAfter(hook, {
        model: ref("deepseek-v4.1-flash-free"),
        messages: [sideQuestion()],
      }),
    ).toEqual({ temperature: 0.2, reasoningEffort: "low" })
  })

  test("a location catalogue lookup that returns no result falls back to the default catalogue", async () => {
    const hook = await setup(reasoningOff, [reduced], undefined, {
      modelList: async (input) => (input?.location ? undefined : { data: [reduced] }),
    })
    expect(
      await optionsAfter(hook, {
        model: ref("deepseek-v4.1-flash-free"),
        messages: [sideQuestion()],
      }),
    ).toEqual({ temperature: 0.2, reasoningEffort: "low" })
  })

  test("a location catalogue that lacks the model does not fall back to the default catalogue", async () => {
    const hook = await setup(reasoningOff, [reduced], {
      directory: "/work/project",
      catalogue: [],
    })
    expect(
      await optionsAfter(hook, {
        model: ref("deepseek-v4.1-flash-free"),
        messages: [sideQuestion()],
      }),
    ).toEqual({ temperature: 0.2 })
  })

  test("a full off variant is applied", async () => {
    const hook = await setup(reasoningOff, [offModel])
    expect(
      await optionsAfter(hook, { model: ref("hy4-flash-free"), messages: [sideQuestion()] }),
    ).toEqual({ temperature: 0.2, reasoningEffort: "none" })
  })

  test("an unsupported model is untouched", async () => {
    const hook = await setup(reasoningOff, [unsupportedModel])
    expect(
      await optionsAfter(hook, {
        model: { providerID: "mystery", id: "mystery-1" },
        messages: [sideQuestion()],
      }),
    ).toEqual({ temperature: 0.2 })
  })

  test("a missing stored value starts with reasoning reduced", async () => {
    const hook = await setup(undefined, [reduced])
    expect(
      await optionsAfter(hook, {
        model: ref("deepseek-v4.1-flash-free"),
        messages: [sideQuestion()],
      }),
    ).toEqual({ temperature: 0.2, reasoningEffort: "low" })
  })

  test("reasoning enabled is untouched", async () => {
    const hook = await setup(reasoningOn, [reduced])
    expect(
      await optionsAfter(hook, {
        model: ref("deepseek-v4.1-flash-free"),
        messages: [sideQuestion()],
      }),
    ).toEqual({ temperature: 0.2 })
  })

  test("a normal session message is untouched", async () => {
    const hook = await setup(reasoningOff, [reduced])
    expect(
      await optionsAfter(hook, {
        model: ref("deepseek-v4.1-flash-free"),
        messages: [ordinaryMessage()],
      }),
    ).toEqual({ temperature: 0.2 })
  })

  test("a model missing from the catalogue is untouched", async () => {
    const hook = await setup(reasoningOff, [reduced])
    expect(
      await optionsAfter(hook, { model: ref("not-listed"), messages: [sideQuestion()] }),
    ).toEqual({ temperature: 0.2 })
  })

  test("a rejected model list leaves options untouched", async () => {
    const hook = await setup(reasoningOff, [reduced], undefined, {
      modelList: async () => {
        throw new Error("the catalogue is unavailable")
      },
    })
    expect(
      await optionsAfter(hook, {
        model: ref("deepseek-v4.1-flash-free"),
        messages: [sideQuestion()],
      }),
    ).toEqual({ temperature: 0.2 })
  })

  test("a toggle on while the catalogue loads does not change the in-flight request", async () => {
    let started!: () => void
    let release!: () => void
    const listing = new Promise<void>((resolve) => {
      started = resolve
    })
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const probe: Probe = {
      modelList: async () => {
        started()
        await gate
        return { data: [reduced] }
      },
    }
    const hook = await setup(reasoningOff, [], undefined, probe)
    const pending = optionsAfter(hook, {
      model: ref("deepseek-v4.1-flash-free"),
      messages: [sideQuestion()],
    })
    await listing
    expect(await probe.rpc!.set({ enabled: true })).toEqual(reasoningOn)
    release()
    expect(await pending).toEqual({ temperature: 0.2, reasoningEffort: "low" })
  })

  test("a toggle off after an enabled request starts leaves it untouched", async () => {
    const probe: Probe = {}
    const hook = await setup(reasoningOn, [reduced], undefined, probe)
    const options: Record<string, unknown> = { temperature: 0.2 }
    const pending = hook({
      model: ref("deepseek-v4.1-flash-free"),
      messages: [sideQuestion()],
      options,
    })
    expect(await probe.rpc!.set({ enabled: false })).toEqual(reasoningOff)
    await pending
    expect(options).toEqual({ temperature: 0.2 })
  })

  test("an enabled setting leaves an unsupported model untouched", async () => {
    const hook = await setup(reasoningOn, [unsupportedModel])
    expect(
      await optionsAfter(hook, {
        model: { providerID: "mystery", id: "mystery-1" },
        messages: [sideQuestion()],
      }),
    ).toEqual({ temperature: 0.2 })
  })
})

describe("the reasoning setting RPC", () => {
  test("a rejected storage write keeps the previous setting and the next write succeeds", async () => {
    const written: unknown[] = []
    let fail = true
    const probe: Probe = {
      storageSet: async (value) => {
        if (fail) {
          fail = false
          throw new Error("disk full")
        }
        written.push(value)
      },
    }
    await setup(reasoningOff, [], undefined, probe)
    const rpc = probe.rpc!
    await expect(rpc.set({ enabled: true })).rejects.toThrow("disk full")
    expect(await rpc.get({})).toEqual(reasoningOff)
    expect(written).toEqual([])
    expect(await rpc.set({ enabled: true })).toEqual(reasoningOn)
    expect(await rpc.get({})).toEqual(reasoningOn)
    expect(written).toEqual([reasoningOn])
  })

  test("the setting changes in memory only after the storage write completes", async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const written: unknown[] = []
    const probe: Probe = {
      storageSet: async (value) => {
        written.push(value)
        await gate
      },
    }
    await setup(reasoningOff, [], undefined, probe)
    const rpc = probe.rpc!
    const pending = rpc.set({ enabled: true })
    await Promise.resolve()
    expect(await rpc.get({})).toEqual(reasoningOff)
    expect(written).toEqual([reasoningOn])
    release()
    expect(await pending).toEqual(reasoningOn)
    expect(await rpc.get({})).toEqual(reasoningOn)
  })

  test("concurrent toggles write in order so the last one wins", async () => {
    const written: unknown[] = []
    let calls = 0
    const probe: Probe = {
      storageSet: async (value) => {
        calls += 1
        if (calls === 1) await new Promise((resolve) => setTimeout(resolve, 20))
        written.push(value)
      },
    }
    await setup(reasoningOff, [], undefined, probe)
    const rpc = probe.rpc!
    const first = rpc.set({ enabled: true })
    const second = rpc.set({ enabled: false })
    expect(await Promise.all([first, second])).toEqual([reasoningOn, reasoningOff])
    expect(written).toEqual([reasoningOn, reasoningOff])
    expect(await rpc.get({})).toEqual(reasoningOff)
  })

  test("a rejected storage read starts reasoning off and a later write succeeds", async () => {
    const written: unknown[] = []
    const probe: Probe = {
      storageGet: async () => {
        throw new Error("storage unavailable")
      },
      storageSet: async (value) => {
        written.push(value)
      },
    }
    const hook = await setup(reasoningOn, [reduced], undefined, probe)
    const rpc = probe.rpc!
    expect(await rpc.get({})).toEqual(reasoningOff)
    expect(
      await optionsAfter(hook, {
        model: ref("deepseek-v4.1-flash-free"),
        messages: [ordinaryMessage()],
      }),
    ).toEqual({ temperature: 0.2 })
    expect(
      await optionsAfter(hook, {
        model: ref("deepseek-v4.1-flash-free"),
        messages: [sideQuestion()],
      }),
    ).toEqual({ temperature: 0.2, reasoningEffort: "low" })
    expect(await rpc.set({ enabled: true })).toEqual(reasoningOn)
    expect(await rpc.get({})).toEqual(reasoningOn)
    expect(written).toEqual([reasoningOn])
    expect(
      await optionsAfter(hook, {
        model: ref("deepseek-v4.1-flash-free"),
        messages: [sideQuestion()],
      }),
    ).toEqual({ temperature: 0.2 })
  })
})
