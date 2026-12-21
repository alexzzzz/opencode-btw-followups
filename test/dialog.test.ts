import { describe, expect, test } from "bun:test"
import {
  askQuickPrompt,
  canClearThread,
  deferUnlessDisposed,
  dialogMode,
  dialogPlaceholder,
  recallQuestion,
  retryAvailable,
  retryFailedQuestion,
  selectionActive,
  submitQuestion,
  unmodifiedDeleteKey,
} from "../src/dialog.ts"
import type { Browse, Recall } from "../src/history.ts"
import type { InteractionMode } from "../src/interaction.ts"
import type { ReadingView } from "../src/reading.ts"
import { EMPTY, type SideState } from "../src/state.ts"

const state = (changes: Partial<SideState> = {}): SideState => ({ ...EMPTY, ...changes })

const view = (changes: Partial<ReadingView> = {}): ReadingView => ({
  above: 0,
  below: 0,
  newAnswers: 0,
  hold: false,
  place: undefined,
  ...changes,
})

const mode = (changes: Partial<InteractionMode> = {}): InteractionMode => ({
  waiting: false,
  typed: false,
  listed: false,
  hasTurns: true,
  canRetry: false,
  canJump: false,
  ...changes,
})

describe("deferred dialog work", () => {
  test("runs once when the dialog is still live", async () => {
    const calls: string[] = []
    deferUnlessDisposed(
      () => false,
      () => calls.push("run"),
    )
    expect(calls).toEqual([])
    await Promise.resolve()
    expect(calls).toEqual(["run"])
  })

  test("does nothing when disposal starts before the microtask runs", async () => {
    let disposing = false
    const calls: string[] = []
    deferUnlessDisposed(
      () => disposing,
      () => calls.push("run"),
    )
    disposing = true
    await Promise.resolve()
    expect(calls).toEqual([])
  })
})

describe("dialog mode", () => {
  test("reads waiting, turns, retry and jump from state and flags", () => {
    const failure = { message: "no answer", question: "what changed?" }
    const turns = [{ turn: { question: "q", answer: "a" }, spokenAt: 1 }]
    expect(
      dialogMode(
        state({ active: "next", paused: true, failure, turns }),
        true,
        true,
        view({ above: 2, below: 1 }),
      ),
    ).toEqual({
      waiting: true,
      typed: true,
      listed: true,
      hasTurns: true,
      canRetry: true,
      canJump: true,
    })
  })

  test("an idle empty session has no turns, retry or jump", () => {
    expect(dialogMode(state(), false, false, view())).toEqual({
      waiting: false,
      typed: false,
      listed: false,
      hasTurns: false,
      canRetry: false,
      canJump: false,
    })
  })

  test("jump is available from either side of the transcript", () => {
    expect(dialogMode(state(), false, false, view({ above: 1 })).canJump).toBe(true)
    expect(dialogMode(state(), false, false, view({ below: 1 })).canJump).toBe(true)
    expect(dialogMode(state(), false, false, view({ above: 0, below: 0 })).canJump).toBe(false)
  })

  test("retry needs a paused failure with a question", () => {
    const failure = { message: "no answer", question: "what changed?" }
    expect(dialogMode(state({ failure }), false, false, view()).canRetry).toBe(false)
    expect(dialogMode(state({ paused: true }), false, false, view()).canRetry).toBe(false)
    expect(
      dialogMode(state({ paused: true, failure: { message: "no answer" } }), false, false, view())
        .canRetry,
    ).toBe(false)
    expect(dialogMode(state({ paused: true, failure }), false, false, view()).canRetry).toBe(true)
  })
})

describe("dialog placeholder", () => {
  test("names the queue, the pause, or a fresh question", () => {
    expect(dialogPlaceholder(state({ active: "work" }))).toBe("ask to queue the next")
    expect(dialogPlaceholder(state({ active: "work", paused: true }))).toBe("ask to queue the next")
    expect(dialogPlaceholder(state({ paused: true }))).toBe("ask to resume the queue")
    expect(dialogPlaceholder(state())).toBe("ask a side question")
  })
})

describe("clear availability", () => {
  test("an idle, empty, unlisted composer with turns can clear", () => {
    expect(canClearThread(mode())).toBe(true)
  })

  test("any missing condition withholds the clear", () => {
    expect(canClearThread(mode({ hasTurns: false }))).toBe(false)
    expect(canClearThread(mode({ waiting: true }))).toBe(false)
    expect(canClearThread(mode({ listed: true }))).toBe(false)
    expect(canClearThread(mode({ typed: true }))).toBe(false)
  })
})

describe("clear key", () => {
  const key = (changes: Partial<Parameters<typeof unmodifiedDeleteKey>[0]> = {}) => ({
    key: "Delete",
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    ...changes,
  })

  test("plain Delete is accepted", () => {
    expect(unmodifiedDeleteKey(key())).toBe(true)
  })

  test("each modifier rejects Delete and other keys are rejected", () => {
    expect(unmodifiedDeleteKey(key({ ctrlKey: true }))).toBe(false)
    expect(unmodifiedDeleteKey(key({ shiftKey: true }))).toBe(false)
    expect(unmodifiedDeleteKey(key({ altKey: true }))).toBe(false)
    expect(unmodifiedDeleteKey(key({ metaKey: true }))).toBe(false)
    expect(unmodifiedDeleteKey(key({ key: "Backspace" }))).toBe(false)
  })
})

describe("retry availability", () => {
  const failure = { message: "no answer", question: "what changed?" }

  test("a paused failed question in an untyped empty composer can retry", () => {
    const failed = state({ paused: true, failure })
    expect(retryAvailable(failed, dialogMode(failed, false, false, view()))).toBe(true)
  })

  test("a missing question, typing or an unavailable retry withholds it", () => {
    const noQuestion = state({ paused: true, failure: { message: "no answer" } })
    const blank = state({ paused: true, failure: { message: "no answer", question: "" } })
    const failed = state({ paused: true, failure })
    expect(retryAvailable(noQuestion, dialogMode(noQuestion, false, false, view()))).toBe(false)
    expect(retryAvailable(blank, dialogMode(blank, false, false, view()))).toBe(false)
    expect(retryAvailable(failed, dialogMode(failed, true, false, view()))).toBe(false)
    expect(retryAvailable(failed, mode({ canRetry: false }))).toBe(false)
  })
})

describe("selection guard", () => {
  test("an active drag or selected text holds the guard", () => {
    expect(selectionActive(false, "")).toBe(false)
    expect(selectionActive(true, "")).toBe(true)
    expect(selectionActive(false, "copied words")).toBe(true)
    expect(selectionActive(true, "copied words")).toBe(true)
  })
})

describe("question action flows", () => {
  const failure = { message: "no answer", question: "what changed?" }
  const failed = state({ paused: true, failure })

  test("a quick prompt is ignored while selecting and otherwise runs the ask flow", () => {
    const calls: string[] = []
    const flow = {
      selecting: () => true,
      disarm: () => calls.push("disarm"),
      closeList: () => calls.push("closeList"),
      scrollToEnd: () => calls.push("scrollToEnd"),
      ask: (question: string) => calls.push(`ask:${question}`),
    }
    expect(askQuickPrompt(flow, "How's it going?")).toBe(false)
    expect(calls).toEqual([])

    const allowed = { ...flow, selecting: () => false }
    expect(askQuickPrompt(allowed, "How's it going?")).toBe(true)
    expect(calls).toEqual([
      "disarm",
      "closeList",
      "scrollToEnd",
      "ask:How's it going?",
    ])
  })

  test("submitting runs disarm, browse reset, list close, scroll and ask in order", () => {
    const calls: string[] = []
    submitQuestion(
      {
        disarm: () => calls.push("disarm"),
        resetBrowse: () => calls.push("resetBrowse"),
        closeList: () => calls.push("closeList"),
        scrollToEnd: () => calls.push("scrollToEnd"),
        ask: (question) => calls.push(`ask:${question}`),
      },
      "what changed?",
    )
    expect(calls).toEqual([
      "disarm",
      "resetBrowse",
      "closeList",
      "scrollToEnd",
      "ask:what changed?",
    ])
  })

  test("retry is withheld by text, selection or an unavailable retry", () => {
    const calls: string[] = []
    const base = {
      fieldText: () => "",
      selecting: () => false,
      state: () => failed,
      mode: () => mode({ canRetry: true }),
      disarm: () => calls.push("disarm"),
      resetBrowse: () => calls.push("resetBrowse"),
      closeList: () => calls.push("closeList"),
      scrollToEnd: () => calls.push("scrollToEnd"),
      retry: () => calls.push("retry"),
    }
    expect(retryFailedQuestion({ ...base, fieldText: () => "draft" })).toBe(false)
    expect(retryFailedQuestion({ ...base, selecting: () => true })).toBe(false)
    expect(retryFailedQuestion({ ...base, mode: () => mode({ canRetry: false }) })).toBe(false)
    expect(calls).toEqual([])

    expect(retryFailedQuestion(base)).toBe(true)
    expect(calls).toEqual([
      "disarm",
      "resetBrowse",
      "closeList",
      "scrollToEnd",
      "retry",
    ])
  })
})

describe("recall flow", () => {
  const move = (changes: Partial<Recall> = {}): Recall => ({
    browse: { index: 2, draft: "half a thought", recalledText: "third" },
    text: "third",
    cursor: 0,
    ...changes,
  })

  const recorder = (changes: { readonly armed?: () => void } = {}) => {
    const calls: string[] = []
    const flow = {
      disarm: () => {
        calls.push("disarm")
        changes.armed?.()
      },
      setBrowse: (browse: Browse) => calls.push(`browse:${JSON.stringify(browse)}`),
      setText: (text: string) => calls.push(`text:${text}`),
      setCursor: (cursor: number) => calls.push(`cursor:${cursor}`),
      setTyped: (typed: boolean) => calls.push(`typed:${typed}`),
    }
    return { calls, flow }
  }

  test("a non-empty recall disarms before updating the field and preserves browse, cursor and typed state", () => {
    let armed = true
    const { calls, flow } = recorder({ armed: () => (armed = false) })
    expect(recallQuestion(move(), flow)).toBe(true)
    expect(armed).toBe(false)
    expect(calls).toEqual([
      "disarm",
      'browse:{"index":2,"draft":"half a thought","recalledText":"third"}',
      "text:third",
      "cursor:0",
      "typed:true",
    ])
  })

  test("recalling back to an empty draft changes no warning and clears typed state", () => {
    let armed = true
    const { calls, flow } = recorder({ armed: () => (armed = false) })
    expect(recallQuestion(move(), flow)).toBe(true)
    expect(armed).toBe(false)
    calls.length = 0
    expect(
      recallQuestion(
        {
          browse: { index: null, draft: "half a thought", recalledText: "" },
          text: "",
          cursor: 12,
        },
        flow,
      ),
    ).toBe(true)
    expect(armed).toBe(false)
    expect(calls).toEqual([
      'browse:{"index":null,"draft":"half a thought","recalledText":""}',
      "text:",
      "cursor:12",
      "typed:false",
    ])
  })

  test("an empty recall leaves an armed warning untouched", () => {
    let armed = true
    const { calls, flow } = recorder({ armed: () => (armed = false) })
    expect(
      recallQuestion(
        {
          browse: { index: null, draft: "", recalledText: "" },
          text: "",
          cursor: 0,
        },
        flow,
      ),
    ).toBe(true)
    expect(armed).toBe(true)
    expect(calls).toEqual([
      'browse:{"index":null,"draft":"","recalledText":""}',
      "text:",
      "cursor:0",
      "typed:false",
    ])
  })

  test("a recall flow with no move reports false and touches nothing", () => {
    let armed = true
    const { calls, flow } = recorder({ armed: () => (armed = false) })
    expect(recallQuestion(undefined, flow)).toBe(false)
    expect(armed).toBe(true)
    expect(calls).toEqual([])
  })
})
