import { describe, expect, test } from "bun:test"
import {
  createDialogController,
  type ComposerField,
  type DialogControllerOptions,
} from "../src/dialog-controller.ts"
import type { Scrollbox } from "../src/reading.ts"
import { EMPTY, type SideState } from "../src/state.ts"

const state = (changes: Partial<SideState> = {}): SideState => ({ ...EMPTY, ...changes })

const turns = (...answers: string[]) => ({
  turns: answers.map((answer, index) => ({
    turn: { question: `question ${index}`, answer },
    spokenAt: 0,
  })),
})

const fakeField = (text = "") => {
  let value = text
  let cursor = text.length
  let focused = 0
  const moves: string[] = []
  const field: ComposerField = {
    text: () => value,
    setText: (next) => {
      value = next
    },
    cursor: () => cursor,
    setCursor: (next) => {
      cursor = next
    },
    focus: () => {
      focused += 1
    },
    moveUp: () => moves.push("up"),
    moveDown: () => moves.push("down"),
  }
  return {
    field,
    text: () => value,
    cursor: () => cursor,
    focused: () => focused,
    moves,
  }
}

const probe = (start: Partial<Scrollbox> = {}) => {
  const scrolled: number[] = []
  const box: Scrollbox = {
    scrollTop: 0,
    height: 10,
    scrollHeight: 100,
    screenY: 40,
    viewport: { screenY: 0 },
    stickyScroll: true,
    scrollTo(top: number) {
      scrolled.push(top)
      this.scrollTop = top
    },
    ...start,
  }
  return { box, scrolled }
}

let controllerId = 0

const setup = (
  changes: Partial<DialogControllerOptions> = {},
  initial: Partial<SideState> = {},
) => {
  controllerId += 1
  let current: SideState = state(initial)
  const calls: string[] = []
  const field = fakeField()
  const scroll = probe()
  let fieldPresent = true
  let scrollPresent = true
  const options: DialogControllerOptions = {
    sessionID: `controller-test-${controllerId}`,
    state: () => current,
    field: () => (fieldPresent ? field.field : undefined),
    scroll: () => (scrollPresent ? scroll.box : undefined),
    selecting: () => false,
    modelName: () => undefined,
    ask: (question) => calls.push(`ask:${question}`),
    retry: () => calls.push("retry"),
    clear: () => calls.push("clear"),
    copy: () => calls.push("copy"),
    close: () => calls.push("close"),
    remember: (draft, place) =>
      calls.push(
        `remember:${draft}:${place ? `${place.top}/${place.height}/${place.scrollHeight}` : "none"}`,
      ),
    releaseRefs: () => calls.push("release"),
    ...changes,
  }
  const controller = createDialogController(options)
  return {
    controller,
    field,
    scroll,
    calls,
    options,
    setState: (next: SideState) => {
      current = next
    },
    setField: (present: boolean) => {
      fieldPresent = present
    },
    setScroll: (present: boolean) => {
      scrollPresent = present
    },
  }
}

describe("shared dialog controller list and recall", () => {
  test("the quick list opens with the first pick, toggles, and focuses the composer on open and close", () => {
    const s = setup()
    s.controller.setChosen(3)
    s.controller.openList()
    expect(s.controller.listed()).toBe(true)
    expect(s.controller.chosen()).toBe(0)
    expect(s.field.focused()).toBe(1)

    s.controller.setChosen(2)
    s.controller.closeList()
    expect(s.controller.listed()).toBe(false)
    expect(s.field.focused()).toBe(2)

    s.controller.closeList()
    expect(s.field.focused()).toBe(2)

    s.controller.toggleList()
    expect(s.controller.listed()).toBe(true)
    expect(s.controller.chosen()).toBe(0)
    expect(s.field.focused()).toBe(3)
    s.controller.toggleList()
    expect(s.controller.listed()).toBe(false)
    expect(s.field.focused()).toBe(4)
  })

  test("openList, toggleList and the open list effect each focus the composer once", () => {
    const opened = setup()
    opened.controller.openList()
    expect(opened.field.focused()).toBe(1)

    const toggled = setup()
    toggled.controller.toggleList()
    expect(toggled.controller.listed()).toBe(true)
    expect(toggled.field.focused()).toBe(1)

    const applied = setup()
    applied.controller.applyListEffect("open")
    expect(applied.controller.listed()).toBe(true)
    expect(applied.field.focused()).toBe(1)
  })

  test("list effects open, close and close the window", () => {
    const s = setup()
    s.controller.applyListEffect("open")
    expect(s.controller.listed()).toBe(true)
    s.controller.applyListEffect("close")
    expect(s.controller.listed()).toBe(false)
    s.controller.applyListEffect("close-window")
    expect(s.calls).toEqual(["close"])
  })

  test("recall moves through asked questions, updates cursor and disarms on text", () => {
    const s = setup({}, { asked: ["older", "newest"], ...turns("answer") })
    s.controller.pressClear()
    expect(s.controller.armed()).toBe(true)
    s.field.field.setText("draft")
    s.field.field.setCursor(0)
    expect(s.controller.recall(-1)).toBe(true)
    expect(s.field.text()).toBe("newest")
    expect(s.field.cursor()).toBe(0)
    expect(s.controller.armed()).toBe(false)
    expect(s.controller.browse()).toEqual({
      index: 1,
      draft: "draft",
      recalledText: "newest",
    })

    expect(s.controller.recall(-1)).toBe(true)
    expect(s.field.text()).toBe("older")
    expect(s.field.cursor()).toBe(0)
    expect(s.controller.browse()).toEqual({
      index: 0,
      draft: "draft",
      recalledText: "older",
    })

    s.field.field.setCursor(s.field.text().length)
    expect(s.controller.recall(1)).toBe(true)
    expect(s.field.text()).toBe("newest")
    expect(s.field.cursor()).toBe("newest".length)
  })

  test("a recall with no field does nothing", () => {
    const s = setup({}, { asked: ["older"] })
    s.setField(false)
    expect(s.controller.recall(-1)).toBe(false)
  })
})

describe("shared dialog controller question flows and clear", () => {
  test("a quick prompt runs disarm, list close, scroll and ask unless selecting", () => {
    const s = setup({}, { asked: ["older"], ...turns("answer") })
    s.controller.pressClear()
    s.controller.openList()
    expect(s.controller.askQuick("How's it going?")).toBe(true)
    expect(s.controller.armed()).toBe(false)
    expect(s.controller.listed()).toBe(false)
    expect(s.scroll.scrolled).toEqual([100])
    expect(s.calls).toEqual(["ask:How's it going?"])

    const selecting = setup({ selecting: () => true }, turns("answer"))
    selecting.controller.pressClear()
    expect(selecting.controller.askQuick("How's it going?")).toBe(false)
    expect(selecting.controller.armed()).toBe(true)
    expect(selecting.calls).toEqual([])
  })

  test("submit runs disarm, browse reset, list close, scroll and ask", () => {
    const s = setup({}, { asked: ["older"], ...turns("answer") })
    s.controller.pressClear()
    s.controller.openList()
    s.controller.submit("what changed?")
    expect(s.controller.armed()).toBe(false)
    expect(s.controller.listed()).toBe(false)
    expect(s.controller.browse()).toEqual({ index: null, draft: "", recalledText: "" })
    expect(s.scroll.scrolled).toEqual([100])
    expect(s.calls).toEqual(["ask:what changed?"])
  })

  test("an empty or whitespace-only submit leaves warning, list, browse and scroll untouched", () => {
    const s = setup({}, { asked: ["older"], ...turns("answer") })
    expect(s.controller.recall(-1)).toBe(true)
    s.controller.pressClear()
    s.controller.openList()
    s.scroll.box.scrollTop = 40
    const browse = s.controller.browse()

    s.controller.submit("")
    s.controller.submit("  \n\t ")

    expect(s.controller.armed()).toBe(true)
    expect(s.controller.listed()).toBe(true)
    expect(s.controller.browse()).toEqual(browse)
    expect(s.scroll.box.scrollTop).toBe(40)
    expect(s.scroll.scrolled).toEqual([])
    expect(s.calls).toEqual([])
  })

  test("a non-empty submit clears the field while a whitespace-only submit leaves it untouched", () => {
    const s = setup({}, turns("answer"))
    s.field.field.setText("  \t ")
    s.controller.onFieldInput()
    s.controller.submit("  \t ")
    expect(s.field.text()).toBe("  \t ")
    expect(s.controller.typed()).toBe(true)
    expect(s.calls).toEqual([])

    s.field.field.setText("what changed?")
    s.controller.submit("what changed?")
    expect(s.field.text()).toBe("")
    expect(s.controller.typed()).toBe(false)
    expect(s.calls).toEqual(["ask:what changed?"])
  })

  test("retry is gated by field text, selection and retry availability", () => {
    const failure = { message: "no answer", question: "question 0" }
    const failed = state({ paused: true, failure, ...turns("answer") })
    const s = setup({}, failed)
    s.field.field.setText("draft")
    expect(s.controller.retryFailed()).toBe(false)
    s.field.field.setText("")
    expect(s.controller.retryFailed()).toBe(true)
    expect(s.calls).toEqual(["retry"])
    expect(s.scroll.scrolled).toEqual([100])

    const selecting = setup({ selecting: () => true }, failed)
    expect(selecting.controller.retryFailed()).toBe(false)
    const unavailable = setup({}, state({ ...turns("answer") }))
    expect(unavailable.controller.retryFailed()).toBe(false)
  })

  test("the clear warning arms, disarms on release-confirmed press and clears once", () => {
    const s = setup({}, turns("answer"))
    s.controller.pressClear()
    expect(s.controller.armed()).toBe(true)
    expect(s.calls).toEqual([])
    s.controller.releaseClear()
    s.controller.pressClear()
    expect(s.controller.armed()).toBe(false)
    expect(s.calls).toEqual(["clear"])
  })

  test("a clear click arms on the first press and confirms on the second", () => {
    const s = setup({}, { ...turns("answer"), pending: ["queued"] })
    s.controller.clearClick()
    expect(s.controller.armed()).toBe(true)
    expect(s.calls).toEqual([])
    s.controller.clearClick()
    expect(s.controller.armed()).toBe(false)
    expect(s.calls).toEqual(["clear"])
  })

  test("field input updates typed state, closes the list and disarms only over text", () => {
    const s = setup({}, turns("answer"))
    s.controller.pressClear()
    s.controller.openList()
    s.controller.onFieldInput()
    expect(s.controller.typed()).toBe(false)
    expect(s.controller.listed()).toBe(false)
    expect(s.controller.armed()).toBe(true)

    s.controller.openList()
    s.field.field.setText("typed")
    s.controller.onFieldInput()
    expect(s.controller.typed()).toBe(true)
    expect(s.controller.listed()).toBe(false)
    expect(s.controller.armed()).toBe(false)
  })

  test("list close does not focus a disposing composer", () => {
    const s = setup()
    s.controller.openList()
    const before = s.field.focused()
    s.controller.dispose()
    s.controller.closeList()
    expect(s.field.focused()).toBe(before)
  })

  test("list open does not focus a disposing composer", () => {
    const opened = setup()
    opened.controller.dispose()
    opened.controller.openList()
    expect(opened.controller.listed()).toBe(true)
    expect(opened.field.focused()).toBe(0)

    const toggled = setup()
    toggled.controller.dispose()
    toggled.controller.toggleList()
    expect(toggled.controller.listed()).toBe(true)
    expect(toggled.field.focused()).toBe(0)

    const applied = setup()
    applied.controller.dispose()
    applied.controller.applyListEffect("open")
    expect(applied.controller.listed()).toBe(true)
    expect(applied.field.focused()).toBe(0)
  })

  test("whole-thread copy respects the selection guard", () => {
    const s = setup()
    s.controller.copyThread()
    expect(s.calls).toEqual(["copy"])
    const selecting = setup({ selecting: () => true })
    selecting.controller.copyThread()
    expect(selecting.calls).toEqual([])
  })

  test("the thinking line names the model and falls back without one", () => {
    expect(setup().controller.thinkingText()).toBe("thinking...")
    expect(setup({ modelName: () => "gpt-test" }).controller.thinkingText()).toBe(
      "gpt-test is thinking...",
    )
  })
})

describe("shared dialog controller scroll and frame reading", () => {
  const fakeReveal = () => {
    const timer = {
      every(_ms: number, _tick: () => void) {
        return () => {}
      },
    }
    return timer
  }

  test("scroll to end moves the box and runs the reading and platform hooks in order", () => {
    const hookCalls: string[] = []
    const s = setup(
      {
        beforeScrollToEnd: () => hookCalls.push("beforeEnd"),
        afterScrollReading: () => hookCalls.push("afterReading"),
        afterScrollToEnd: () => hookCalls.push("afterEnd"),
      },
      turns("one", "two"),
    )
    s.controller.scrollToEnd()
    expect(s.scroll.scrolled).toEqual([100])
    expect(s.scroll.box.scrollTop).toBe(100)
    expect(hookCalls).toEqual(["beforeEnd", "afterReading", "afterEnd"])
  })

  test("a scroll event updates reading counts unless the platform ignores it", () => {
    let ignored = true
    const hookCalls: string[] = []
    const s = setup(
      {
        ignoreScroll: () => ignored,
        beforeScroll: () => hookCalls.push("before"),
        afterScrollReading: () => hookCalls.push("after"),
      },
      turns("one"),
    )
    s.scroll.box.scrollTop = 50
    s.controller.onScroll()
    expect(s.controller.view().above).toBe(0)
    expect(hookCalls).toEqual([])

    ignored = false
    s.controller.onScroll()
    expect(s.controller.view().above).toBe(50)
    expect(s.controller.view().below).toBe(40)
    expect(hookCalls).toEqual(["before", "after"])
  })

  test("a frame pass reports the playing turn and held anchor to reading", () => {
    const hookCalls: string[] = []
    const s = setup(
      {
        revealTimer: fakeReveal(),
        afterFrameReading: () => hookCalls.push("afterReading"),
        afterFrame: () => hookCalls.push("afterFrame"),
      },
      turns("x".repeat(400)),
    )
    s.scroll.box.scrollTop = 90
    s.controller.holdFrame(true)
    expect(hookCalls).toEqual(["afterReading", "afterFrame"])
    expect(s.controller.view().hold).toBe(true)

    const empty = setup({ revealTimer: fakeReveal() }, { turns: [] })
    empty.scroll.box.scrollTop = 90
    empty.controller.holdFrame(true)
    expect(empty.controller.view().hold).toBe(false)
  })

  test("answer count zero applies at once while a new count waits for a live dialog", async () => {
    const hookCalls: string[] = []
    const s = setup(
      {
        afterAnswerCount: () => hookCalls.push("after"),
      },
      turns("one"),
    )
    s.controller.onAnswerCount(0)
    expect(hookCalls).toEqual(["after"])

    s.scroll.box.scrollTop = 0
    s.setState(state(turns("one", "two")))
    s.controller.onAnswerCount(2)
    expect(s.controller.view().newAnswers).toBe(0)
    await Promise.resolve()
    expect(s.controller.view().newAnswers).toBe(2)
    expect(hookCalls).toEqual(["after", "after"])
  })
})

describe("shared dialog controller close and disposal", () => {
  test("dispose captures draft and place, remembers, and releases render references", () => {
    const s = setup({}, turns("one"))
    s.field.field.setText("typed draft")
    s.scroll.box.scrollTop = 42.6
    s.scroll.box.height = 11
    s.scroll.box.scrollHeight = 120
    s.controller.dispose()
    expect(s.controller.disposing()).toBe(true)
    expect(s.calls).toEqual(["remember:typed draft:43/11/120", "release"])
    const once = s.calls.length
    s.controller.dispose()
    expect(s.calls.length).toBe(once)
  })

  test("a recalled question that was not asked is not saved as the draft on close", () => {
    const s = setup({}, {
      asked: ["asked question"],
      ...turns("answer"),
    })
    expect(s.controller.recall(-1)).toBe(true)
    expect(s.field.text()).toBe("asked question")
    s.controller.dispose()
    expect(s.calls).toContain("remember::0/10/100")
  })

  test("without a scroller the saved reading place is remembered", () => {
    const place = { top: 20, height: 10, scrollHeight: 100 }
    const s = setup({}, { ...turns("one"), place })
    s.setScroll(false)
    s.controller.dispose()
    expect(s.calls).toContain("remember::20/10/100")
  })

  test("deferred work and deferred answer counts do nothing after disposal", async () => {
    const calls: string[] = []
    const hookCalls: string[] = []
    const s = setup(
      {
        afterAnswerCount: () => hookCalls.push("after"),
      },
      { turns: [] },
    )
    s.controller.defer(() => calls.push("late"))
    s.controller.onAnswerCount(2)
    s.controller.dispose()
    await Promise.resolve()
    expect(calls).toEqual([])
    expect(hookCalls).toEqual([])
    expect(s.controller.view().newAnswers).toBe(0)
  })
})
