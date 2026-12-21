import { describe, expect, test } from "bun:test"
import {
  locatedModel,
  locatedSessionModel,
  locatedSessionModelName,
  modelEntry,
  reasoningCanToggle,
  reasoningOptions,
  reasoningStateFor,
  reasoningStateLabel,
  reasoningSupport,
  type ReasoningModel,
} from "../src/reasoning.ts"

const model = (over: Partial<ReasoningModel> = {}): ReasoningModel => ({
  providerID: "anthropic",
  modelID: "claude-sonnet-4-5",
  package: "@opencode/ai/providers/anthropic",
  ...over,
})

const bare = (providerID: string, modelID = "unknown"): ReasoningModel => ({ providerID, modelID })

const off = (over: Partial<ReasoningModel> = {}) => reasoningOptions(model(over), false)

describe("reasoningOptions", () => {
  test("reasoning left on sends no override", () => {
    expect(reasoningOptions(model(), true)).toEqual({ state: "unchanged" })
  })

  test("a provider with no known control is unsupported", () => {
    expect(reasoningOptions(bare("mystery"), false)).toEqual({ state: "unsupported" })
  })

  test("an Anthropic model disables thinking", () => {
    expect(off()).toEqual({ state: "applied", options: { thinking: { type: "disabled" } } })
  })

  test("an Anthropic-compatible endpoint disables thinking", () => {
    expect(off({ providerID: "qwen", package: "@opencode/ai/providers/anthropic-compatible" })).toEqual({
      state: "applied",
      options: { thinking: { type: "disabled" } },
    })
  })

  test("an OpenAI model sends the effort off value", () => {
    expect(
      off({ providerID: "openai", modelID: "gpt-5.1", package: "@opencode/ai/providers/openai" }),
    ).toEqual({ state: "applied", options: { reasoningEffort: "none" } })
  })

  test("an OpenAI-compatible endpoint sends the effort off value", () => {
    expect(
      off({
        providerID: "gateway",
        modelID: "gpt-5.1",
        package: "@opencode/ai/providers/openai-compatible",
      }),
    ).toEqual({ state: "applied", options: { reasoningEffort: "none" } })
  })

  test("a Mistral model sends the effort off value", () => {
    expect(
      off({ providerID: "mistral", modelID: "mistral-large", package: "@opencode/ai/providers/mistral" }),
    ).toEqual({ state: "applied", options: { reasoningEffort: "none" } })
  })

  test("a Gemini model zeroes the budget and omits thoughts", () => {
    expect(
      off({ providerID: "google", modelID: "gemini-2.5-flash", package: "@opencode/ai/providers/google" }),
    ).toEqual({
      state: "applied",
      options: { thinkingConfig: { thinkingBudget: 0, includeThoughts: false } },
    })
  })

  test("a Z.ai model disables thinking", () => {
    expect(off({ providerID: "zai", modelID: "glm-5", package: "@opencode/ai/providers/zai" })).toEqual({
      state: "applied",
      options: { thinking: { type: "disabled" } },
    })
  })

  test("an Alibaba model turns thinking off", () => {
    expect(
      off({ providerID: "alibaba", modelID: "qwen3-max", package: "@opencode/ai/providers/alibaba" }),
    ).toEqual({ state: "applied", options: { enableThinking: false } })
  })

  test("a Venice model turns reasoning off", () => {
    expect(
      off({ providerID: "venice", modelID: "venice-uncensored", package: "@opencode/ai/providers/venice" }),
    ).toEqual({ state: "applied", options: { reasoning: { enabled: false } } })
  })

  test("a Cohere model disables thinking", () => {
    expect(
      off({ providerID: "cohere", modelID: "command-a", package: "@opencode/ai/providers/cohere" }),
    ).toEqual({ state: "applied", options: { thinking: { type: "disabled" } } })
  })

  test("a Claude model on Bedrock disables thinking", () => {
    expect(
      off({
        providerID: "amazon-bedrock",
        modelID: "anthropic.claude-sonnet-4-5",
        package: "@opencode/ai/providers/amazon-bedrock",
      }),
    ).toEqual({ state: "applied", options: { thinking: { type: "disabled" } } })
  })

  test("an Anthropic Claude 3.7 model disables thinking", () => {
    expect(
      off({ providerID: "anthropic", modelID: "claude-3-7-sonnet-20250219" }),
    ).toEqual({ state: "applied", options: { thinking: { type: "disabled" } } })
  })

  test("a Claude 3.7 model named family first disables thinking", () => {
    expect(
      off({ providerID: "anthropic", modelID: "claude-sonnet-3-7" }),
    ).toEqual({ state: "applied", options: { thinking: { type: "disabled" } } })
  })

  test("a Claude 3.7 model on Bedrock disables thinking", () => {
    expect(
      off({
        providerID: "amazon-bedrock",
        modelID: "anthropic.claude-3-7-sonnet-20250219-v1:0",
        package: "@opencode/ai/providers/amazon-bedrock",
      }),
    ).toEqual({ state: "applied", options: { thinking: { type: "disabled" } } })
  })

  test("an older Claude 3.5 model stays unsupported", () => {
    expect(off({ providerID: "anthropic", modelID: "claude-3-5-sonnet-20241022" })).toEqual({
      state: "unsupported",
    })
    expect(
      off({
        providerID: "amazon-bedrock",
        modelID: "anthropic.claude-3-5-sonnet-20241022-v2:0",
        package: "@opencode/ai/providers/amazon-bedrock",
      }),
    ).toEqual({ state: "unsupported" })
  })

  test("a Bedrock model whose effort list has no off value is unsupported", () => {
    expect(
      off({
        providerID: "amazon-bedrock",
        modelID: "amazon.nova-pro-v1:0",
        package: "@opencode/ai/providers/amazon-bedrock",
      }),
    ).toEqual({ state: "unsupported" })
  })

  test("a Codex model that always reasons is unsupported", () => {
    for (const modelID of ["gpt-5.1-codex", "gpt-5.1-codex-mini", "gpt-5.2-codex"]) {
      expect(
        off({ providerID: "openai", modelID, package: "@opencode/ai/providers/openai" }),
      ).toEqual({ state: "unsupported" })
      expect(
        off({
          providerID: "gateway",
          modelID,
          package: "@opencode/ai/providers/openai-compatible",
        }),
      ).toEqual({ state: "unsupported" })
    }
  })

  test("an o-series model that always reasons is unsupported", () => {
    expect(
      off({ providerID: "openai", modelID: "o3-mini", package: "@opencode/ai/providers/openai" }),
    ).toEqual({ state: "unsupported" })
  })

  test("an OpenAI model without reasoning is unsupported", () => {
    expect(
      off({ providerID: "openai", modelID: "gpt-4o", package: "@opencode/ai/providers/openai" }),
    ).toEqual({ state: "unsupported" })
  })

  test("an unknown model on an OpenAI provider is unsupported", () => {
    expect(off(bare("openai"))).toEqual({ state: "unsupported" })
  })

  test("an older Claude model without a thinking switch is unsupported", () => {
    expect(off({ providerID: "anthropic", modelID: "claude-3-haiku-20240307" })).toEqual({
      state: "unsupported",
    })
  })

  test("an older Gemini model without a thinking budget is unsupported", () => {
    expect(off(bare("google", "gemini-1.5-pro"))).toEqual({ state: "unsupported" })
  })

  test("a base GPT-5 model that always reasons is unsupported", () => {
    expect(
      off({ providerID: "openai", modelID: "gpt-5", package: "@opencode/ai/providers/openai" }),
    ).toEqual({ state: "unsupported" })
  })

  test("a model that requires its reasoning field is unsupported", () => {
    expect(off({ compatibility: { requireReasoning: true } })).toEqual({ state: "unsupported" })
  })

  test("the package decides before the provider id", () => {
    expect(off({ providerID: "opencode", package: "@opencode/ai/providers/anthropic" })).toEqual({
      state: "applied",
      options: { thinking: { type: "disabled" } },
    })
  })

  test("a provider id decides when the package is missing", () => {
    expect(reasoningOptions(bare("google", "gemini-2.5-flash"), false)).toEqual({
      state: "applied",
      options: { thinkingConfig: { thinkingBudget: 0, includeThoughts: false } },
    })
  })
})

describe("catalogue variants", () => {
  const gateway = (
    modelID: string,
    variants: NonNullable<ReasoningModel["variants"]>,
  ): ReasoningModel => ({
    providerID: "opencode",
    modelID,
    package: "@opencode/ai/providers/openai-compatible",
    variants,
  })

  test("a catalogue off variant is the option the request carries", () => {
    const model = gateway("hy4-flash-free", [
      { settings: { reasoningEffort: "none" } },
      { settings: { reasoningEffort: "high" } },
    ])
    expect(reasoningOptions(model, false)).toEqual({
      state: "applied",
      options: { reasoningEffort: "none" },
    })
  })

  test("a catalogue thinking switch is the option the request carries", () => {
    const model = gateway("qwen3.8-flash", [
      { settings: { thinking: { type: "disabled" } } },
      { settings: { thinking: { type: "adaptive" }, effort: "high" } },
    ])
    expect(reasoningOptions(model, false)).toEqual({
      state: "applied",
      options: { thinking: { type: "disabled" } },
    })
  })

  test("a catalogue zero budget is the option the request carries", () => {
    const model = gateway("gemini-4", [
      { settings: { thinkingConfig: { thinkingBudget: 0, includeThoughts: false } } },
    ])
    expect(reasoningOptions(model, false)).toEqual({
      state: "applied",
      options: { thinkingConfig: { thinkingBudget: 0, includeThoughts: false } },
    })
  })

  test("a catalogue reduced level is the option the request carries", () => {
    const model = gateway("deepseek-v4.1-flash-free", [
      { settings: { reasoningEffort: "low" } },
      { settings: { reasoningEffort: "high" } },
      { settings: { reasoningEffort: "max" } },
    ])
    expect(reasoningOptions(model, false)).toEqual({
      state: "reduced",
      level: "low",
      options: { reasoningEffort: "low" },
    })
    expect(reasoningSupport(model)).toBe("supported")
  })

  test("the cheapest catalogue level wins over the listed order", () => {
    const model = gateway("deepseek-v4.1-flash-free", [
      { settings: { reasoningEffort: "high" } },
      { settings: { reasoningEffort: "low" } },
    ])
    expect(reasoningOptions(model, false)).toEqual({
      state: "reduced",
      level: "low",
      options: { reasoningEffort: "low" },
    })
  })

  test("a minimal catalogue variant is reduced to minimal", () => {
    const model = gateway("seaglass-alpha-free", [
      { settings: { reasoningEffort: "minimal" } },
      { settings: { reasoningEffort: "low" } },
    ])
    expect(reasoningOptions(model, false)).toEqual({
      state: "reduced",
      level: "minimal",
      options: { reasoningEffort: "minimal" },
    })
  })

  test("a medium catalogue variant is reduced to medium", () => {
    const model = gateway("medium-only", [
      { settings: { reasoningEffort: "medium" } },
      { settings: { reasoningEffort: "high" } },
    ])
    expect(reasoningOptions(model, false)).toEqual({
      state: "reduced",
      level: "medium",
      options: { reasoningEffort: "medium" },
    })
  })

  test("an included low thinking level is reduced", () => {
    const model = gateway("gemini-4-argon", [
      { settings: { thinkingConfig: { includeThoughts: true, thinkingLevel: "low" } } },
      { settings: { thinkingConfig: { includeThoughts: true, thinkingLevel: "high" } } },
    ])
    expect(reasoningOptions(model, false)).toEqual({
      state: "reduced",
      level: "low",
      options: { thinkingConfig: { includeThoughts: true, thinkingLevel: "low" } },
    })
  })

  test("an off variant wins over a cheaper reduced variant", () => {
    const model = gateway("hy4-flash-free", [
      { settings: { reasoningEffort: "low" } },
      { settings: { reasoningEffort: "none" } },
    ])
    expect(reasoningOptions(model, false)).toEqual({
      state: "applied",
      options: { reasoningEffort: "none" },
    })
  })

  test("a Codex model keeps its catalogue off variant", () => {
    const model = gateway("gpt-5.1-codex", [
      { settings: { reasoningEffort: "none" } },
      { settings: { reasoningEffort: "high" } },
    ])
    expect(reasoningOptions(model, false)).toEqual({
      state: "applied",
      options: { reasoningEffort: "none" },
    })
  })

  test("a Codex model keeps its reduced catalogue variant", () => {
    const model = gateway("gpt-5.1-codex-mini", [{ settings: { reasoningEffort: "low" } }])
    expect(reasoningOptions(model, false)).toEqual({
      state: "reduced",
      level: "low",
      options: { reasoningEffort: "low" },
    })
  })

  test("a Codex model that requires reasoning stays unsupported", () => {
    const model = gateway("gpt-5.1-codex", [{ settings: { reasoningEffort: "none" } }])
    expect(reasoningOptions({ ...model, compatibility: { requireReasoning: true } }, false)).toEqual({
      state: "unsupported",
    })
  })

  test("a catalogue whose cheapest level is high is unsupported", () => {
    const model = gateway("deepseek-v4-pro", [
      { settings: { reasoningEffort: "high" } },
      { settings: { reasoningEffort: "max" } },
    ])
    expect(reasoningOptions(model, false)).toEqual({ state: "unsupported" })
    expect(reasoningSupport(model)).toBe("unsupported")
  })

  test("requireReasoning wins over a reduced variant", () => {
    const model = gateway("always-thinks-reduced", [{ settings: { reasoningEffort: "low" } }])
    expect(reasoningOptions({ ...model, compatibility: { requireReasoning: true } }, false)).toEqual({
      state: "unsupported",
    })
  })

  test("a model that requires its reasoning field ignores its variants", () => {
    const model = gateway("always-thinks", [{ settings: { reasoningEffort: "none" } }])
    expect(reasoningOptions({ ...model, compatibility: { requireReasoning: true } }, false)).toEqual({
      state: "unsupported",
    })
  })

  test("reasoning left on sends no override even with an off variant", () => {
    const model = gateway("hy4-flash-free", [{ settings: { reasoningEffort: "none" } }])
    expect(reasoningOptions(model, true)).toEqual({ state: "unchanged" })
  })
})

describe("reasoningSupport", () => {
  test("a provider with a known control is supported", () => {
    expect(reasoningSupport(model())).toBe("supported")
  })

  test("a provider with no known control is unsupported", () => {
    expect(reasoningSupport(bare("mystery"))).toBe("unsupported")
  })

  test("a model that always reasons is unsupported", () => {
    expect(
      reasoningSupport({ providerID: "openai", modelID: "o3-mini", package: "@opencode/ai/providers/openai" }),
    ).toBe("unsupported")
  })
})

describe("reasoningStateLabel", () => {
  test("an unchanged request reads on and a full off option reads off", () => {
    expect(reasoningStateLabel({ state: "unchanged" })).toBe("on")
    expect(reasoningStateLabel({ state: "applied", options: {} })).toBe("off")
  })

  test("a reduced decision names its level", () => {
    expect(reasoningStateLabel({ state: "reduced", level: "low", options: {} })).toEqual({
      level: "low",
    })
  })

  test("an unsupported decision reads unsupported", () => {
    expect(reasoningStateLabel({ state: "unsupported" })).toBe("unsupported")
  })
})

describe("modelEntry", () => {
  const entry: ReasoningModel = {
    providerID: "openai",
    modelID: "gpt-5.1",
    package: "@opencode/ai/providers/openai",
  }

  test("the catalogue entry wins over the compact ref", () => {
    expect(modelEntry({ providerID: "openai", modelID: "gpt-5.1" }, [entry])).toBe(entry)
  })

  test("a ref the catalogue does not know resolves to nothing", () => {
    expect(modelEntry({ providerID: "openai", modelID: "gpt-4o" }, [entry])).toBeUndefined()
    expect(modelEntry(undefined, [entry])).toBeUndefined()
  })
})

describe("locatedModel", () => {
  const ref = { providerID: "openai", modelID: "gpt-5.1" }
  const entry: ReasoningModel = {
    providerID: "openai",
    modelID: "gpt-5.1",
    package: "@opencode/ai/providers/openai",
  }

  test("a model missing from the session catalogue does not fall back to the default one", () => {
    const list = (location?: { readonly directory: string }) =>
      location ? [] : [entry]
    expect(locatedModel(ref, { directory: "/work/project" }, list)).toBeUndefined()
  })

  test("a session catalogue that was not returned falls back to the default one", () => {
    const list = (location?: { readonly directory: string }) =>
      location ? undefined : [entry]
    expect(locatedModel(ref, { directory: "/work/project" }, list)).toBe(entry)
  })

  test("a session without a location reads the default catalogue", () => {
    expect(locatedModel(ref, undefined, () => [entry])).toBe(entry)
  })
})

const sessionOwn = { providerID: "openai", id: "gpt-5.1" }
const sessionLocation = { directory: "/work/project" }
const sessionEntry: ReasoningModel = {
  providerID: "openai",
  modelID: "gpt-5.1",
  name: "GPT-5.1",
  package: "@opencode/ai/providers/openai",
}

describe("locatedSessionModel", () => {
  test("a session model present in its location catalogue resolves to the entry", () => {
    const list = (at?: { readonly directory: string }) => (at ? [sessionEntry] : [])
    expect(
      locatedSessionModel({ own: sessionOwn, location: sessionLocation, list }),
    ).toBe(sessionEntry)
  })

  test("a model missing from its location catalogue does not fall back to the default one", () => {
    const list = (at?: { readonly directory: string }) => (at ? [] : [sessionEntry])
    expect(
      locatedSessionModel({ own: sessionOwn, location: sessionLocation, list }),
    ).toBeUndefined()
  })

  test("a failed location lookup falls back to the default catalogue", () => {
    const list = (at?: { readonly directory: string }) => (at ? undefined : [sessionEntry])
    expect(
      locatedSessionModel({ own: sessionOwn, location: sessionLocation, list }),
    ).toBe(sessionEntry)
  })

  test("a session without a location reads the default catalogue", () => {
    expect(
      locatedSessionModel({
        own: sessionOwn,
        location: undefined,
        list: () => [sessionEntry],
      }),
    ).toBe(sessionEntry)
  })

  test("a session without a model resolves to nothing", () => {
    expect(
      locatedSessionModel({
        own: undefined,
        location: sessionLocation,
        list: () => [sessionEntry],
      }),
    ).toBeUndefined()
  })

  test("a missing catalogue entry is unsupported and cannot toggle", () => {
    const model = locatedSessionModel({
      own: sessionOwn,
      location: sessionLocation,
      list: () => [],
    })
    expect(model).toBeUndefined()
    expect(reasoningStateFor(model, false)).toBe("unsupported")
    expect(reasoningStateFor(model, true)).toBe("unsupported")
    expect(reasoningCanToggle(model)).toBe(false)
  })

  test("a catalogue entry keeps its reasoning state and toggle", () => {
    const model = locatedSessionModel({
      own: sessionOwn,
      location: sessionLocation,
      list: () => [sessionEntry],
    })
    expect(reasoningStateFor(model, false)).toBe("off")
    expect(reasoningStateFor(model, true)).toBe("on")
    expect(reasoningCanToggle(model)).toBe(true)
  })
})

describe("locatedSessionModelName", () => {
  test("a catalogue entry supplies the displayed name", () => {
    expect(
      locatedSessionModelName({
        own: sessionOwn,
        location: sessionLocation,
        list: () => [sessionEntry],
      }),
    ).toBe("GPT-5.1")
  })

  test("a model missing from its location catalogue displays the session model id", () => {
    const list = (at?: { readonly directory: string }) => (at ? [] : [sessionEntry])
    expect(locatedSessionModelName({ own: sessionOwn, location: sessionLocation, list })).toBe(
      "gpt-5.1",
    )
  })

  test("a failed location lookup uses the default catalogue name", () => {
    const list = (at?: { readonly directory: string }) => (at ? undefined : [sessionEntry])
    expect(locatedSessionModelName({ own: sessionOwn, location: sessionLocation, list })).toBe(
      "GPT-5.1",
    )
  })

  test("an entry without a name displays the session model id", () => {
    const unnamed: ReasoningModel = { providerID: "openai", modelID: "gpt-5.1" }
    expect(
      locatedSessionModelName({
        own: sessionOwn,
        location: sessionLocation,
        list: () => [unnamed],
      }),
    ).toBe("gpt-5.1")
  })

  test("a session without a model displays no name", () => {
    expect(
      locatedSessionModelName({
        own: undefined,
        location: sessionLocation,
        list: () => [sessionEntry],
      }),
    ).toBeUndefined()
  })
})
