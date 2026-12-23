import { describe, expect, test } from "bun:test"
import type { GuiModelClient, GuiSessionInfo, GuiSessionModel } from "../src/gui-model.ts"
import {
  createModelRefresher,
  createSessionDeleteStream,
  type GuiEventClient,
} from "../src/gui-session.ts"

const deferred = <Value,>() => {
  let resolve!: (value: Value) => void
  const promise = new Promise<Value>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe("the GUI model refresher", () => {
  test("ignores an older lookup that finishes after a newer one", async () => {
    const pending: Array<ReturnType<typeof deferred<GuiSessionInfo>>> = []
    const client: GuiModelClient = {
      session: {
        get: () => {
          const request = deferred<GuiSessionInfo>()
          pending.push(request)
          return request.promise
        },
      },
      model: { list: async () => ({ data: [] }) },
    }
    const published: GuiSessionModel[] = []
    const refresher = createModelRefresher(
      (sessionKey) => ({ sessionID: sessionKey, client }),
      (model) => published.push(model),
    )

    const older = refresher.refresh("ses_a")
    const newer = refresher.refresh("ses_b")
    pending[1]!.resolve({ model: { providerID: "opencode", id: "newer" } })
    await newer
    pending[0]!.resolve({ model: { providerID: "opencode", id: "older" } })
    await older

    expect(published.map((model) => model.name)).toEqual(["newer"])
  })
})

describe("the GUI session delete stream", () => {
  test("dispatches only session.deleted events and stops on demand", async () => {
    let aborted = false
    const client: GuiEventClient = {
      event: {
        subscribe: ({ signal }) => {
          signal.addEventListener("abort", () => {
            aborted = true
          })
          return (async function* () {
            yield { type: "session.updated", data: { sessionID: "ignored" } }
            yield { type: "session.deleted", data: { sessionID: "ses_a" } }
            await new Promise<void>((resolve) => {
              if (signal.aborted) resolve()
              else signal.addEventListener("abort", () => resolve(), { once: true })
            })
          })()
        },
      },
    }
    const stream = createSessionDeleteStream(client, 0)
    const seen: string[] = []
    const deleted = new Promise<string>((resolve) => {
      stream.onDeleted((sessionID) => {
        seen.push(sessionID)
        resolve(sessionID)
      })
    })

    expect(await deleted).toBe("ses_a")
    expect(seen).toEqual(["ses_a"])
    stream.stop()
    expect(aborted).toBe(true)
  })
})
