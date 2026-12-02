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

const setup = async (
  stored: unknown,
  catalogue: readonly ReasoningModel[],
  host?: SessionHost,
) => {
  let hook: GenerateHook | undefined
  const context = {
    storage: {
      get: async () => stored,
      set: async () => {},
    },
    rpc: {
      register: async () => ({ dispose: async () => {} }),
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
      list: async (input?: { readonly location?: { readonly directory?: string } }) => ({
        data:
          host !== undefined && input?.location?.directory === host.directory
            ? host.catalogue
            : catalogue,
      }),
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
})
