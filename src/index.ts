import { Plugin } from "@opencode/plugin"
import contract, { enabledOf } from "./contract.ts"
import { isSideQuestion } from "./prompt.ts"
import { reasoningOptions } from "./reasoning.ts"

const KEY = "btw-followups.reasoning"

export default Plugin.define({
  id: "btw-followups",
  async setup(context) {
    let reasoning = { enabled: enabledOf(await context.storage.get(KEY)) ?? false }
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
      const last = [...input.messages].reverse().find((entry) => entry.role === "user")
      if (!last || last.role !== "user") return
      const text = last.content.find((part) => part.type === "text")
      if (!text || text.type !== "text" || !isSideQuestion(text.text)) return
      const location = await context.session
        .get({ sessionID: input.sessionID })
        .then(
          (session) => session.location,
          () => undefined,
        )
      const models = await context.model
        .list(location ? { location } : undefined)
        .then(
          (result) => result,
          () => undefined,
        )
      const model = models?.data.find(
        (entry) => entry.providerID === input.model.providerID && entry.modelID === input.model.id,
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
