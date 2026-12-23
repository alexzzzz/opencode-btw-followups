import { createSignal } from "solid-js"
import { Command, ComposerPill, Plugin, Style, type SessionRef } from "@opencode/plugin/gui"
import contract, { enabledOf } from "../contract.ts"
import { threadCopy } from "../copy.ts"
import {
  createSpokenCountTracker,
  type GuiMessageClient,
  type GuiModelClient,
} from "../gui-model.ts"
import {
  createModelRefresher,
  createSessionDeleteStream,
  type GuiEventClient,
  type SessionDeleteStream,
} from "../gui-session.ts"
import { createListeners } from "../listeners.ts"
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
import { createSelectionGuard } from "./selection.ts"
import { GUI_CSS } from "./styles.ts"

type GuiSessionGenerationClient = {
  readonly session: {
    readonly generate: (
      input: { readonly sessionID: string; readonly prompt: string },
      options?: { readonly signal?: AbortSignal },
    ) => Promise<{ readonly text: string }>
  }
}

type GuiSessionClient = GuiModelClient & GuiMessageClient & GuiSessionGenerationClient

const LIVE_CHECK_MS = 100

export default Plugin.define({
  setup(context) {
    const [sides, setSides] = createSignal<Sides>(new Map())
    const [windowSession, setWindowSession] = createSignal<string | undefined>(undefined)
    const [reasoningOn, setReasoningOn] = createSignal(false)
    const [model, setModel] = createSignal<ReasoningModel | undefined>(undefined)
    const [modelName, setModelName] = createSignal<string | undefined>(undefined)
    const [spokenCounts, setSpokenCounts] = createSignal<ReadonlyMap<string, number>>(new Map())

    const sessionRefs = new Map<string, SessionRef>()
    const serverRefs = new Map<string, SessionRef["server"]>()
    const serverStreams = new Map<
      string,
      { readonly client: GuiEventClient; readonly stream: SessionDeleteStream }
    >()
    const deleteHandlers = createListeners<[sessionKey: string]>()
    const onDeleted = (handler: (sessionKey: string) => void) => deleteHandlers.add(handler)

    const rememberServer = (server: SessionRef["server"]) => {
      serverRefs.set(server.id, server)
    }

    const liveServer = (server: SessionRef["server"]) =>
      serverRefs.get(server.id) ?? server

    const syncServerStream = (server: SessionRef["server"]) => {
      const client = server.client as unknown as GuiEventClient
      const existing = serverStreams.get(server.id)
      if (existing?.client === client) return { client, changed: false }
      existing?.stream.stop()
      const stream = createSessionDeleteStream(client)
      stream.onDeleted((sessionID) => {
        let matched: string | undefined
        for (const [key, ref] of sessionRefs) {
          if (ref.server.id === server.id && ref.id === sessionID) {
            matched = key
            break
          }
        }
        if (matched === undefined) return
        sessionRefs.delete(matched)
        deleteHandlers.emit(matched)
      })
      serverStreams.set(server.id, { client, stream })
      return { client, changed: true }
    }

    const syncDeleteStreams = () => {
      const changed = new Set<string>()
      for (const [serverId, server] of serverRefs) {
        if (syncServerStream(server).changed) changed.add(serverId)
      }
      return changed
    }

    const rememberSession = (session: SessionRef): SessionRef => {
      sessionRefs.set(session.key, session)
      rememberServer(session.server)
      syncServerStream(liveServer(session.server))
      return session
    }

    const resyncSessionClient = (sessionKey: string) => {
      const session = sessionRefs.get(sessionKey)
      if (!session) return undefined
      const client = syncServerStream(liveServer(session.server)).client
      return {
        sessionID: session.id,
        client: client as unknown as GuiSessionClient,
      }
    }

    const spokenTracker = createSpokenCountTracker(
      resyncSessionClient,
      (counts) => setSpokenCounts(counts),
    )

    const reasoningClient = () => context.client.rpc(contract)
    const reasoningSettings = createReasoningSettings({
      read: async () => {
        syncDeleteStreams()
        return enabledOf(await reasoningClient().get({}))
      },
      write: async (enabled) => {
        syncDeleteStreams()
        return enabledOf(await reasoningClient().set({ enabled }))
      },
      onChange: setReasoningOn,
    })

    const view = (sessionKey: string) => stateOf(sides(), sessionKey)
    const currentSession = () => context.sessions.current()
    const spoken = (sessionKey: string) => spokenCounts().get(sessionKey) ?? 0
    const copyTarget = () => windowSession() ?? currentSession()?.key

    let dialogHandle: ReturnType<typeof context.dialogs.open> | undefined
    let dialogToken = 0
    let liveWatch: ReturnType<typeof setInterval> | undefined
    const skipRemember = new Set<number>()
    const selection = createSelectionGuard()

    const modelRefresher = createModelRefresher(
      resyncSessionClient,
      (result) => {
        setModel(result.entry)
        setModelName(result.name)
      },
    )

    const refreshLiveWindow = () => {
      const changed = syncDeleteStreams()
      if (changed.size === 0) return
      const sessionKey = windowSession()
      if (sessionKey === undefined) return
      const session = sessionRefs.get(sessionKey)
      if (!session || !changed.has(session.server.id)) return
      void modelRefresher.refresh(sessionKey)
      void spokenTracker.refresh(sessionKey)
    }

    const stopLiveWatch = () => {
      if (liveWatch !== undefined) clearInterval(liveWatch)
      liveWatch = undefined
    }

    const startLiveWatch = () => {
      if (liveWatch !== undefined) return
      liveWatch = setInterval(refreshLiveWindow, LIVE_CHECK_MS)
    }

    function lowerWindow() {
      stopLiveWatch()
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
      sessionKey: string,
      draft: string,
      place: Reading | undefined,
    ) {
      const skip = skipRemember.delete(token)
      if (!skip) thread.remember(sessionKey, draft, place)
      if (token === dialogToken && windowSession() === sessionKey) {
        dialogHandle = undefined
        stopLiveWatch()
        setWindowSession(undefined)
      }
    }

    const stopOwnDeletes = onDeleted((sessionKey) => {
      if (windowSession() === sessionKey) {
        skipRemember.add(dialogToken)
        lowerWindow()
      }
      spokenTracker.forget(sessionKey)
    })

    const thread: SessionThread = createSessionThread({
      async generate(sessionKey, prompt, signal) {
        await reasoningSettings.prepare()
        const target = resyncSessionClient(sessionKey)
        if (!target) throw new Error("The session is no longer open.")
        const result = await target.client.session.generate(
          { sessionID: target.sessionID, prompt },
          { signal },
        )
        if (sides().has(sessionKey)) await spokenTracker.refresh(sessionKey)
        return result
      },
      onDeleted,
      spoken,
      current: () => currentSession()?.key,
      raise(sessionKey) {
        if (windowSession() === sessionKey) return
        if (context.dialogs.active()) return
        const session = currentSession()
        if (!session || session.key !== sessionKey) return
        openSession(rememberSession(session))
      },
      releasePlayback,
      publish(next) {
        setSides(next)
      },
    })

    async function copyThread(sessionKey: string) {
      if (selection.selecting()) return
      const turns = view(sessionKey).turns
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

    function ask(sessionKey: string, question: string) {
      try {
        thread.ask(sessionKey, question)
      } catch (error) {
        thread.crash(sessionKey, error)
      }
    }

    function openSession(session: SessionRef | undefined, question?: string) {
      if (!session) return
      const known = rememberSession(session)
      const sessionKey = known.key
      if (windowSession() === sessionKey) {
        if (question?.trim()) ask(sessionKey, question)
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
            sessionID={sessionKey}
            state={() => view(sessionKey)}
            spoken={() => spoken(sessionKey)}
            selecting={selection.selecting}
            modelName={modelName}
            reasoning={() => reasoningStateFor(model(), reasoningOn())}
            canToggleReasoning={() => reasoningCanToggle(model())}
            onReasoning={flipReasoning}
            ask={(next) => ask(sessionKey, next)}
            retry={() => thread.retry(sessionKey)}
            clear={() => thread.clear(sessionKey)}
            copy={() => void copyThread(sessionKey)}
            close={() => {
              try {
                dialog.close()
              } catch {}
            }}
            onClosed={(draft, place) => closed(token, sessionKey, draft, place)}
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
      setWindowSession(sessionKey)
      startLiveWatch()
      void modelRefresher.refresh(sessionKey)
      void spokenTracker.refresh(sessionKey)
      if (view(sessionKey).pending.length > 0) thread.send(sessionKey)
      if (question?.trim()) ask(sessionKey, question)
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
          const session = currentSession()
          if (!session) return
          openSession(rememberSession(session), input?.trim())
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
            const session = currentSession()
            if (session) openSession(rememberSession(session))
          },
        }
      }),
    )
    cleanups.push(
      context.add(Command, (): Command => {
        const sessionKey = copyTarget()
        const enabled = sessionKey !== undefined && view(sessionKey).turns.length > 0
        return {
          id: "copy",
          title: "Copy the whole side thread",
          description: "Copy every question and answer of this session's side thread",
          keywords: "btw aside side question follow-up copy",
          group: "Session",
          section: "session",
          enabled,
          run: () => {
            const target = copyTarget()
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
          const session = input.session
          const sessionKey = session.key
          if (!showsBadge(sides(), sessionKey, windowSession())) return undefined
          const state = stateOf(sides(), sessionKey)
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
            run: () => openSession(session),
          }
        },
      }),
    )

    return () => {
      stopLiveWatch()
      lowerWindow()
      thread.dispose()
      stopOwnDeletes()
      for (const entry of serverStreams.values()) entry.stream.stop()
      serverStreams.clear()
      serverRefs.clear()
      deleteHandlers.clear()
      selection.dispose()
      for (const dispose of cleanups.reverse()) {
        try {
          void dispose()
        } catch {}
      }
    }
  },
})
