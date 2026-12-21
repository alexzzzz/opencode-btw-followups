import { createSignal } from "solid-js"
import { Command, ComposerPill, Plugin, Style } from "@opencode/plugin/gui"
import contract, { enabledOf } from "../contract.ts"
import { threadCopy } from "../copy.ts"
import { readSessionModel, readSpokenCount, type GuiMessageClient, type GuiModelClient } from "../gui-model.ts"
import { releasePlayback } from "../playback.ts"
import {
  reasoningCanToggle,
  reasoningStateFor,
  type ReasoningModel,
} from "../reasoning.ts"
import { createReasoningSettings } from "../reasoning-settings.ts"
import { showsBadge, stateOf, type Reading, type Sides } from "../state.ts"
import { createSessionThread, type SessionThread } from "../thread.ts"
import { ThreadDialog } from "./dialog.tsx"
import { GUI_CSS } from "./styles.ts"

export default Plugin.define({
  setup(context) {
    const [sides, setSides] = createSignal<Sides>(new Map())
    const [windowSession, setWindowSession] = createSignal<string | undefined>(undefined)
    const [reasoningOn, setReasoningOn] = createSignal(false)
    const [model, setModel] = createSignal<ReasoningModel | undefined>(undefined)
    const [modelName, setModelName] = createSignal<string | undefined>(undefined)
    const [spokenCounts, setSpokenCounts] = createSignal<ReadonlyMap<string, number>>(new Map())

    const reasoningRpc = context.client.rpc(contract)
    const reasoningSettings = createReasoningSettings({
      read: async () => enabledOf(await reasoningRpc.get({})),
      write: async (enabled) => enabledOf(await reasoningRpc.set({ enabled })),
      onChange: setReasoningOn,
    })

    const view = (sessionID: string) => stateOf(sides(), sessionID)
    const currentSessionID = () => context.sessions.current()?.id
    const spoken = (sessionID: string) => spokenCounts().get(sessionID) ?? 0

    let dialogHandle: ReturnType<typeof context.dialogs.open> | undefined
    let dialogToken = 0
    let modelRequest = 0
    const spokenRequests = new Map<string, number>()
    const skipRemember = new Set<number>()

    async function refreshSpoken(sessionID: string) {
      const seq = (spokenRequests.get(sessionID) ?? 0) + 1
      spokenRequests.set(sessionID, seq)
      const count = await readSpokenCount(context.client as unknown as GuiMessageClient, sessionID)
      if (seq !== spokenRequests.get(sessionID)) return
      if (count === undefined) return
      setSpokenCounts((before) => {
        if (before.get(sessionID) === count) return before
        const next = new Map(before)
        next.set(sessionID, count)
        return next
      })
    }

    async function refreshModel(sessionID: string) {
      const seq = ++modelRequest
      const result = await readSessionModel(context.client as unknown as GuiModelClient, sessionID)
      if (seq !== modelRequest) return
      setModel(result.entry)
      setModelName(result.name)
    }

    function lowerWindow() {
      const handle = dialogHandle
      dialogHandle = undefined
      if (windowSession() !== undefined) setWindowSession(undefined)
      if (handle) {
        try {
          handle.close()
        } catch {}
      }
    }

    function closed(
      token: number,
      sessionID: string,
      draft: string,
      place: Reading | undefined,
    ) {
      const skip = skipRemember.delete(token)
      if (!skip) thread.remember(sessionID, draft, place)
      if (token === dialogToken && windowSession() === sessionID) {
        dialogHandle = undefined
        setWindowSession(undefined)
      }
    }

    const deleteHandlers = new Set<(sessionID: string) => void>()
    const stopWatch = new AbortController()

    const sleep = (ms: number) =>
      new Promise<void>((resolve) => {
        const finish = () => {
          clearTimeout(timer)
          stopWatch.signal.removeEventListener("abort", finish)
          resolve()
        }
        const timer = setTimeout(finish, ms)
        stopWatch.signal.addEventListener("abort", finish, { once: true })
      })

    void (async () => {
      while (!stopWatch.signal.aborted) {
        try {
          for await (const event of context.client.event.subscribe({
            types: ["session.deleted"],
            signal: stopWatch.signal,
          })) {
            if (stopWatch.signal.aborted) break
            if (event.type !== "session.deleted") continue
            const sessionID = event.data.sessionID
            if (windowSession() === sessionID) {
              skipRemember.add(dialogToken)
              lowerWindow()
            }
            for (const handler of [...deleteHandlers]) handler(sessionID)
          }
        } catch {}
        if (stopWatch.signal.aborted) break
        await sleep(1500)
      }
    })()

    const thread: SessionThread = createSessionThread({
      async generate(sessionID, prompt, signal) {
        await reasoningSettings.prepare()
        const result = await context.client.session.generate({ sessionID, prompt }, { signal })
        await refreshSpoken(sessionID)
        return result
      },
      onDeleted(handler) {
        deleteHandlers.add(handler)
        return () => {
          deleteHandlers.delete(handler)
        }
      },
      spoken,
      current: currentSessionID,
      raise(sessionID) {
        if (windowSession() === sessionID) return
        if (context.dialogs.active()) return
        if (currentSessionID() !== sessionID) return
        openSession(sessionID)
      },
      releasePlayback,
      publish(next) {
        setSides(next)
      },
    })

    async function copyThread(sessionID: string) {
      const turns = view(sessionID).turns
      if (turns.length === 0) return
      const whole = threadCopy(turns.map((item) => item.turn))
      try {
        await context.system.copy(whole)
        context.toast.show({ title: "Copied the side thread", variant: "success" })
      } catch {
        context.toast.show({ title: "Could not copy the side thread", variant: "error" })
      }
    }

    function flipReasoning() {
      if (!reasoningCanToggle(model())) return
      void reasoningSettings.toggle()
    }

    function ask(sessionID: string, question: string) {
      try {
        thread.ask(sessionID, question)
      } catch (error) {
        thread.crash(sessionID, error)
      }
    }

    function openSession(sessionID: string | undefined, question?: string) {
      if (!sessionID) return
      if (windowSession() === sessionID) {
        if (question?.trim()) ask(sessionID, question)
        return
      }
      const token = ++dialogToken
      setModel(undefined)
      setModelName(undefined)
      lowerWindow()
      let handle: ReturnType<typeof context.dialogs.open> | undefined
      try {
        handle = context.dialogs.open((dialog) => (
          <ThreadDialog
            ctx={context}
            sessionID={sessionID}
            state={() => view(sessionID)}
            spoken={() => spoken(sessionID)}
            modelName={modelName}
            reasoning={() => reasoningStateFor(model(), reasoningOn())}
            canToggleReasoning={() => reasoningCanToggle(model())}
            onReasoning={flipReasoning}
            ask={(next) => ask(sessionID, next)}
            retry={() => thread.retry(sessionID)}
            clear={() => thread.clear(sessionID)}
            copy={() => void copyThread(sessionID)}
            close={() => {
              try {
                dialog.close()
              } catch {}
            }}
            onClosed={(draft, place) => closed(token, sessionID, draft, place)}
          />
        ))
      } catch {
        if (dialogToken === token) {
          dialogHandle = undefined
          setWindowSession(undefined)
        }
        return
      }
      dialogHandle = handle
      setWindowSession(sessionID)
      void refreshModel(sessionID)
      void refreshSpoken(sessionID)
      if (view(sessionID).pending.length > 0) thread.send(sessionID)
      if (question?.trim()) ask(sessionID, question)
    }

    const cleanups: Array<() => void | Promise<void>> = []
    cleanups.push(context.add(Style, GUI_CSS))
    cleanups.push(
      context.add(Command, (): Command => ({
        id: "ask",
        title: "Ask a follow-up question",
        description:
          "A side thread that answers follow-up questions in order without touching the conversation",
        keywords: "btw aside side question follow-up",
        group: "Session",
        section: "session",
        slash: { name: "btw", arguments: true },
        run: (input) => {
          const sessionID = currentSessionID()
          if (!sessionID) return
          openSession(sessionID, input?.trim())
        },
      })),
    )
    cleanups.push(
      context.add(Command, (): Command => {
        const enabled = windowSession() === undefined
        return {
          id: "open",
          title: "Open the side thread",
          description: "The follow-up window for this session, with nothing asked",
          keywords: "btw aside side question follow-up",
          group: "Session",
          section: "session",
          bind: "mod+alt+shift+b",
          enabled,
          run: () => {
            if (windowSession() !== undefined) return
            const sessionID = currentSessionID()
            if (sessionID) openSession(sessionID)
          },
        }
      }),
    )
    cleanups.push(
      context.add(Command, (): Command => {
        const sessionID = windowSession() ?? currentSessionID()
        const enabled = sessionID !== undefined && view(sessionID).turns.length > 0
        return {
          id: "copy",
          title: "Copy the whole side thread",
          description: "Copy every question and answer of this session's side thread",
          keywords: "btw aside side question follow-up copy",
          group: "Session",
          section: "session",
          enabled,
          run: () => {
            const target = windowSession() ?? currentSessionID()
            if (target) void copyThread(target)
          },
        }
      }),
    )
    cleanups.push(
      context.add(ComposerPill, {
        id: "status",
        order: 10,
        show(input) {
          const sessionID = input.session.id
          if (!showsBadge(sides(), sessionID, windowSession())) return undefined
          const state = stateOf(sides(), sessionID)
          const label = state.failure
            ? "btw · retry"
            : state.active !== undefined
              ? "btw · thinking"
              : state.pending.length > 0
                ? `btw · ${state.pending.length} waiting`
                : "btw"
          return {
            label,
            icon: "bubble-5",
            ...(state.failure ? { tone: "danger" as const } : {}),
            title: "Open the side thread",
            run: () => openSession(sessionID),
          }
        },
      }),
    )

    return () => {
      lowerWindow()
      thread.dispose()
      stopWatch.abort()
      for (const dispose of cleanups.reverse()) {
        try {
          void dispose()
        } catch {}
      }
    }
  },
})
