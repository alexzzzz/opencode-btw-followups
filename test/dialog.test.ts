import { describe, expect, test } from "bun:test"
import {
  askQuickPrompt,
  canClearThread,
  createAnswerReveal,
  createDialogClearConfirm,
  deferUnlessDisposed,
  dialogMode,
  dialogPlaceholder,
  recallQuestion,
  retryAvailable,
  retryFailedQuestion,
  selectionActive,
  submitQuestion,
  thinkingLabel,
  unmodifiedDeleteKey,
} from "../src/dialog.ts"
import { CONFIRM_MS, type ClearTimer } from "../src/confirm.ts"
import type { Browse, Recall } from "../src/history.ts"
import type { InteractionMode } from "../src/interaction.ts"
import type { Timer } from "../src/playback.ts"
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

describe("thinking line", () => {
  test("names the model and falls back when no name is known", () => {
    expect(thinkingLabel("gpt-test")).toBe("gpt-test is thinking...")
    expect(thinkingLabel(undefined)).toBe("thinking...")
    expect(thinkingLabel("")).toBe("thinking...")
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

  test("submitting an empty or whitespace-only question runs no flow callback", () => {
    const calls: string[] = []
    const flow = {
      clearField: () => calls.push("clearField"),
      disarm: () => calls.push("disarm"),
      resetBrowse: () => calls.push("resetBrowse"),
      closeList: () => calls.push("closeList"),
      scrollToEnd: () => calls.push("scrollToEnd"),
      ask: (question: string) => calls.push(`ask:${question}`),
    }
    submitQuestion(flow, "")
    submitQuestion(flow, "   \t\n  ")
    expect(calls).toEqual([])
  })

  test("submitting runs clear, disarm, browse reset, list close, scroll and ask in order", () => {
    const calls: string[] = []
    submitQuestion(
      {
        clearField: () => calls.push("clearField"),
        disarm: () => calls.push("disarm"),
        resetBrowse: () => calls.push("resetBrowse"),
        closeList: () => calls.push("closeList"),
        scrollToEnd: () => calls.push("scrollToEnd"),
        ask: (question) => calls.push(`ask:${question}`),
      },
      "what changed?",
    )
    expect(calls).toEqual([
      "clearField",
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

const revealClock = () => {
  let task: (() => void) | undefined
  const intervals: number[] = []
  const timer: Timer = {
    every(ms, tick) {
      intervals.push(ms)
      task = tick
      return () => {
        task = undefined
      }
    },
  }
  return {
    timer,
    intervals,
    tick() {
      const current = task
      if (current) current()
    },
    running: () => task !== undefined,
  }
}

const turn = (question: string, answer: string) => ({ turn: { question, answer }, spokenAt: 0 })

describe("answer reveal wiring", () => {
  test("fake time ticks the newest answer from a whole older answer to done", () => {
    const clock = revealClock()
    const older = turn("first", "older answer  ")
    const newest = turn("second", "abcdef")
    const current = state({ turns: [older, newest] })
    const reveal = createAnswerReveal("reveal-ticks", () => current, clock.timer)

    expect(reveal.answerText(0)).toBe("older answer")
    expect(reveal.answerText(1)).toBe("a")
    expect(reveal.answerStreaming(0)).toBe(false)
    expect(reveal.answerStreaming(1)).toBe(true)
    expect(clock.intervals).toEqual([16])
    expect(reveal.playingTurn()).toBe(newest.turn)
    expect(reveal.playback.revealing()).toBe(true)

    clock.tick()
    expect(reveal.answerText(1)).toBe("ab")
    expect(reveal.answerStreaming(0)).toBe(false)
    expect(reveal.answerStreaming(1)).toBe(true)
    clock.tick()
    expect(reveal.answerText(1)).toBe("abc")
    expect(reveal.answerText(0)).toBe("older answer")
    expect(reveal.playingTurn()).toBe(newest.turn)

    clock.tick()
    clock.tick()
    expect(reveal.answerText(1)).toBe("abcde")
    expect(reveal.playingTurn()).toBe(newest.turn)

    clock.tick()
    expect(reveal.answerText(1)).toBe("abcdef")
    expect(reveal.answerStreaming(1)).toBe(false)
    expect(reveal.playback.revealing()).toBe(false)
    expect(reveal.playingTurn()).toBeUndefined()
    expect(clock.running()).toBe(false)
  })


  test("a played answer stays whole and reports no playing turn", () => {
    const clock = revealClock()
    const item = turn("question", "abc")
    const current = state({ turns: [item] })
    const first = createAnswerReveal("reveal-played", () => current, clock.timer)
    expect(first.answerText(0)).toBe("a")
    clock.tick()
    clock.tick()
    expect(first.answerText(0)).toBe("abc")
    expect(first.playingTurn()).toBeUndefined()

    const reopened = createAnswerReveal("reveal-played", () => current, clock.timer)
    expect(reopened.answerText(0)).toBe("abc")
    expect(reopened.playback.revealing()).toBe(false)
    expect(reopened.playingTurn()).toBeUndefined()
    expect(clock.running()).toBe(false)
  })

  test("stopping playback cancels the timer and holds the text where it was", () => {
    const clock = revealClock()
    const item = turn("question", "x".repeat(900))
    const current = state({ turns: [item] })
    const reveal = createAnswerReveal("reveal-stop", () => current, clock.timer)
    expect(reveal.answerText(0)).toBe("x".repeat(10))
    clock.tick()
    expect(reveal.answerText(0)).toBe("x".repeat(20))
    expect(clock.running()).toBe(true)

    reveal.playback.stop()
    expect(clock.running()).toBe(false)
    clock.tick()
    expect(reveal.answerText(0)).toBe("x".repeat(20))
  })

  test("the default timer adapter uses the host interval until playback stops", () => {
    const realSetInterval = globalThis.setInterval
    const realClearInterval = globalThis.clearInterval
    const handler: { current: (() => void) | undefined } = { current: undefined }
    const id = { fake: "interval" }
    const intervals: number[] = []
    const cleared: unknown[] = []
    globalThis.setInterval = ((run: () => void, ms?: number) => {
      intervals.push(ms ?? -1)
      handler.current = run
      return id as unknown as ReturnType<typeof setInterval>
    }) as unknown as typeof setInterval
    globalThis.clearInterval = ((value: unknown) => {
      cleared.push(value)
    }) as unknown as typeof clearInterval
    try {
      const current = state({ turns: [turn("question", "hello")] })
      const reveal = createAnswerReveal("reveal-default", () => current)
      expect(reveal.answerText(0)).toBe("h")
      expect(intervals).toEqual([16])
      handler.current?.()
      expect(reveal.answerText(0)).toBe("he")
      reveal.playback.stop()
      expect(cleared).toEqual([id])
    } finally {
      globalThis.setInterval = realSetInterval
      globalThis.clearInterval = realClearInterval
    }
  })
})

type ClearTask = {
  readonly at: number
  readonly order: number
  readonly run: () => void
  cancelled: boolean
}

const clearClock = () => {
  let time = 0
  let order = 0
  const tasks: ClearTask[] = []
  const timer: ClearTimer = {
    now: () => time,
    after(ms, run) {
      const task: ClearTask = { at: time + ms, order: order++, run, cancelled: false }
      tasks.push(task)
      return () => {
        task.cancelled = true
      }
    },
  }
  const advance = (ms: number) => {
    const target = time + ms
    while (true) {
      const next = tasks
        .filter((task) => !task.cancelled && task.at <= target)
        .sort((left, right) => left.at - right.at || left.order - right.order)[0]
      if (!next) break
      tasks.splice(tasks.indexOf(next), 1)
      time = next.at
      next.run()
    }
    time = target
  }
  return { timer, advance }
}

describe("dialog clear confirmation timer wiring", () => {
  test("arming expires after four fake seconds and disarms the warning", () => {
    const clock = clearClock()
    let cleared = 0
    const changes: boolean[] = []
    const confirm = createDialogClearConfirm(
      {
        count: () => 2,
        clear: () => {
          cleared += 1
        },
        onArmed: (armed) => changes.push(armed),
      },
      clock.timer,
    )
    expect(confirm.armed()).toBe(false)
    confirm.press()
    expect(confirm.armed()).toBe(true)
    expect(changes).toEqual([true])
    expect(cleared).toBe(0)
    clock.advance(CONFIRM_MS - 1)
    expect(confirm.armed()).toBe(true)
    clock.advance(1)
    expect(confirm.armed()).toBe(false)
    expect(changes).toEqual([true, false])
    expect(cleared).toBe(0)
  })

  test("a release between presses confirms and a late press resets the warning", () => {
    const clock = clearClock()
    let cleared = 0
    const changes: boolean[] = []
    const confirm = createDialogClearConfirm(
      {
        count: () => 1,
        clear: () => {
          cleared += 1
        },
        onArmed: (armed) => changes.push(armed),
      },
      clock.timer,
    )
    confirm.press()
    clock.advance(80)
    confirm.release()
    clock.advance(120)
    confirm.press()
    expect(cleared).toBe(1)
    expect(confirm.armed()).toBe(false)
    expect(changes).toEqual([true, false])
    clock.advance(CONFIRM_MS + 1000)
    expect(cleared).toBe(1)

    confirm.press()
    clock.advance(500)
    confirm.press()
    expect(confirm.armed()).toBe(true)
    expect(cleared).toBe(1)
    clock.advance(CONFIRM_MS - 1)
    expect(confirm.armed()).toBe(true)
    clock.advance(1)
    expect(confirm.armed()).toBe(false)
    confirm.disarm()
    expect(confirm.armed()).toBe(false)
    confirm.press()
    expect(confirm.armed()).toBe(true)
  })

  test("an empty thread neither arms nor confirms", () => {
    const clock = clearClock()
    let count = 0
    let cleared = 0
    const confirm = createDialogClearConfirm(
      {
        count: () => count,
        clear: () => {
          cleared += 1
        },
      },
      clock.timer,
    )
    confirm.press()
    expect(confirm.armed()).toBe(false)
    count = 1
    confirm.press()
    expect(confirm.armed()).toBe(true)
    count = 0
    confirm.release()
    confirm.press()
    expect(cleared).toBe(0)
    expect(confirm.armed()).toBe(false)
  })

  test("the default timer adapter schedules and cancels four-second host timeouts", () => {
    const realSetTimeout = globalThis.setTimeout
    const realClearTimeout = globalThis.clearTimeout
    const realNow = Date.now
    let now = 1000
    let nextId = 1
    const tasks: Array<{ id: number; at: number; run: () => void; cancelled: boolean }> = []
    Date.now = () => now
    globalThis.setTimeout = ((run: () => void, ms?: number) => {
      const task = { id: nextId++, at: now + (ms ?? 0), run, cancelled: false }
      tasks.push(task)
      return task.id as unknown as ReturnType<typeof setTimeout>
    }) as unknown as typeof setTimeout
    globalThis.clearTimeout = ((id: unknown) => {
      const task = tasks.find((item) => item.id === id)
      if (task) task.cancelled = true
    }) as unknown as typeof clearTimeout
    const advance = (ms: number) => {
      const target = now + ms
      while (true) {
        const next = tasks
          .filter((task) => !task.cancelled && task.at <= target)
          .sort((left, right) => left.at - right.at || left.id - right.id)[0]
        if (!next) break
        tasks.splice(tasks.indexOf(next), 1)
        now = next.at
        next.run()
      }
      now = target
    }
    try {
      let cleared = 0
      const confirm = createDialogClearConfirm({
        count: () => 2,
        clear: () => {
          cleared += 1
        },
      })
      confirm.press()
      expect(confirm.armed()).toBe(true)
      expect(tasks[0]?.at).toBe(1000 + CONFIRM_MS)
      const first = tasks[0]
      confirm.disarm()
      expect(first?.cancelled).toBe(true)
      confirm.press()
      advance(CONFIRM_MS - 1)
      expect(confirm.armed()).toBe(true)
      advance(1)
      expect(confirm.armed()).toBe(false)
      confirm.press()
      advance(80)
      confirm.release()
      advance(120)
      confirm.press()
      expect(cleared).toBe(1)
      expect(confirm.armed()).toBe(false)
    } finally {
      globalThis.setTimeout = realSetTimeout
      globalThis.clearTimeout = realClearTimeout
      Date.now = realNow
    }
  })
})
