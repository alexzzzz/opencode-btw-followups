import { Plugin } from "@opencode/plugin"
import contract, { enabledOf } from "./contract.ts"
import { isSideQuestion } from "./prompt.ts"
import { modelEntry, reasoningOptions, type ReasoningModel } from "./reasoning.ts"

const KEY = "btw-followups.reasoning"

export default Plugin.define({
  id: "btw-followups",
  async setup(context) {
    let stored: unknown
    try {
      stored = await context.storage.get(KEY)
    } catch {
      stored = undefined
    }
    let reasoning = { enabled: enabledOf(stored) ?? false }
    let writes = Promise.resolve()

    const rpc = await context.rpc.register(contract, {
      get: async () => reasoning,
      set: (input) => {
        const done = writes.then(async () => {
          const next = { enabled: enabledOf(input) ?? reasoning.enabled }
          await context.storage.set(KEY, next)
          reasoning = next
          return reasoning
        })
        writes = done.then(
          () => undefined,
          () => undefined,
        )
        return done
      },
    })

    const generate = await context.session.hook("generate", async (input) => {
      const enabled = reasoning.enabled
      if (enabled) return
      const last = input.messages.findLast((entry) => entry.role === "user")
      if (!last || last.role !== "user") return
      const text = last.content.find((part) => part.type === "text")
      if (!text || text.type !== "text" || !isSideQuestion(text.text)) return
      const location = await context.session
        .get({ sessionID: input.sessionID })
        .then(
          (session) => session.location,
          () => undefined,
        )
      const readCatalogue = (where?: { readonly directory: string }) =>
        context.model
          .list(where ? { location: where } : undefined)
          .then(
            (result) => result?.data as readonly ReasoningModel[] | undefined,
            () => undefined,
          )
      let models: readonly ReasoningModel[] | undefined
      if (location) models = await readCatalogue(location)
      if (models === undefined) models = await readCatalogue()
      const model = modelEntry(
        { providerID: input.model.providerID, modelID: input.model.id },
        models,
      )
      if (!model) return
      const decision = reasoningOptions(model, enabled)
      if (decision.state !== "applied" && decision.state !== "reduced") return
      Object.assign(input.options, decision.options)
    })

    return async () => {
      await generate.dispose()
      await rpc.dispose()
    }
  },
})
