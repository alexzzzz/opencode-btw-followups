import { describe, expect, test } from "bun:test"
import {
  createTerminalDialogController,
  type TerminalAnchor,
  type TerminalComposer,
  type TerminalDialogOptions,
  type TerminalKeyEvent,
  type TerminalScroller,
} from "../src/terminal-controller.ts"
import { bindings, type Binding, type Intent } from "../src/interaction.ts"
import { QUICK_PROMPTS } from "../src/quick.ts"
import { EMPTY, type SideState } from "../src/state.ts"

const state = (changes: Partial<SideState> = {}): SideState => ({ ...EMPTY, ...changes })

const turns = (...answers: string[]) => ({
  turns: answers.map((answer, index) => ({
    turn: { question: `question ${index}`, answer },
    spokenAt: 0,
  })),
})

const fakeComposer = (text = "") => {
  let value = text
  let cursor = text.length
  let height = 1
  let focused = 0
  let upMoves = 0
  let downMoves = 0
  const moves: string[] = []
  const composer: TerminalComposer = {
    get plainText() {
      return value
    },
    setText(next) {
      value = next
    },
    get cursorOffset() {
      return cursor
    },
    set cursorOffset(next) {
      cursor = next
    },
    moveCursorUp() {
      moves.push("up")
      if (upMoves > 0) {
        upMoves -= 1
        cursor -= 1
      }
    },
    moveCursorDown() {
      moves.push("down")
      if (downMoves > 0) {
        downMoves -= 1
        cursor += 1
      }
    },
    focus() {
      focused += 1
    },
    get height() {
      return height
    },
  }
  return {
    composer,
    text: () => value,
    cursor: () => cursor,
    setCursor: (next: number) => {
      cursor = next
    },
    setHeight: (next: number) => {
      height = next
    },
    focused: () => focused,
    moves,
    moveUpChanges: (count: number) => {
      upMoves = count
    },
    moveDownChanges: (count: number) => {
      downMoves = count
    },
  }
}

const fakeScroller = (start: { scrollTop?: number; height?: number; scrollHeight?: number } = {}) => {
  let scrollTop = start.scrollTop ?? 0
  const height = start.height ?? 10
  let scrollHeight = start.scrollHeight ?? 100
  let stickyScroll = true
  const calls: string[] = []
  const scroller: TerminalScroller = {
    get scrollTop() {
      return scrollTop
    },
    get height() {
      return height
    },
    get scrollHeight() {
      return scrollHeight
    },
    get stickyScroll() {
      return stickyScroll
    },
    set stickyScroll(value: boolean) {
      stickyScroll = value
    },
    scrollTo(top: number) {
      calls.push(`to:${top}`)
      scrollTop = top
    },
    scrollBy(delta: number, unit?: "viewport") {
      calls.push(`by:${delta}:${unit ?? "cell"}`)
      const max = Math.max(0, scrollHeight - height)
      scrollTop = Math.max(0, Math.min(max, scrollTop + delta * height))
    },
    viewport: { screenY: 0 },
  }
  return {
    scroller,
    calls,
    scrollTop: () => scrollTop,
    setScrollTop: (next: number) => {
      scrollTop = next
    },
    setScrollHeight: (next: number) => {
      scrollHeight = next
    },
    sticky: () => stickyScroll,
  }
}

const fakeEvent = (changes: Partial<TerminalKeyEvent> = {}) => {
  let prevented = 0
  const event: TerminalKeyEvent = {
    preventDefault: () => {
      prevented += 1
    },
    ...changes,
  }
  return { event, prevented: () => prevented }
}

const fakeRevealTimer = () => ({
  every(_ms: number, _tick: () => void) {
    return () => {}
  },
})

let terminalId = 0

const setup = (
  changes: Partial<TerminalDialogOptions> = {},
  initial: Partial<SideState> = {},
) => {
  terminalId += 1
  let current: SideState = state(initial)
  const calls: string[] = []
  const field = fakeComposer()
  const scroll = fakeScroller()
  let anchor: TerminalAnchor | undefined = { screenY: 40 }
  const options: TerminalDialogOptions = {
    sessionID: `terminal-controller-${terminalId}`,
    state: () => current,
    rows: () => 30,
    reasoning: () => "on",
    modelName: () => undefined,
    selecting: () => false,
    ask: (question) => calls.push(`ask:${question}`),
    retry: () => calls.push("retry"),
    clear: () => calls.push("clear"),
    close: () => calls.push("close"),
    copy: () => calls.push("copy"),
    remember: (draft, place) =>
      calls.push(
        `remember:${draft}:${place ? `${place.top}/${place.height}/${place.scrollHeight}` : "none"}`,
      ),
    revealTimer: fakeRevealTimer(),
    ...changes,
  }
  const controller = createTerminalDialogController(options)
  controller.attachField(field.composer)
  controller.attachScroller(scroll.scroller)
  controller.attachHeld(anchor)
  return {
    controller,
    field,
    scroll,
    calls,
    options,
    setState: (next: SideState) => {
      current = next
    },
    setSelecting: (value: boolean) => {
      ;(options as { selecting: () => boolean }).selecting = () => value
    },
    setAnchor: (next: TerminalAnchor | undefined) => {
      anchor = next
      controller.attachHeld(next)
    },
  }
}

const bindingOf = (controller: ReturnType<typeof createTerminalDialogController>, intent: Intent) => {
  const command = controller.layer().commands.find((item) => item.intent === intent)
  if (!command) throw new Error(`missing intent ${intent}`)
  return command
}

const keyBinding: Binding = {
  id: "test",
  bind: "test",
  title: "Test",
  intent: "clear",
  enabled: () => true,
  effect: () => undefined,
}

describe("terminal dialog controller mount and close", () => {
  test("mount defers focus and puts the stored draft back", async () => {
    const s = setup({}, { draft: "saved draft" })
    s.controller.mount()
    expect(s.field.focused()).toBe(0)
    expect(s.field.text()).toBe("")
    await Promise.resolve()
    expect(s.field.focused()).toBe(1)
    expect(s.field.text()).toBe("saved draft")
  })

  test("a dialog disposed before mount touches nothing and releases its references", async () => {
    const s = setup({}, { draft: "saved draft" })
    s.field.composer.setText("typed")
    s.scroll.setScrollTop(42.6)
    s.controller.dispose()
    s.controller.mount()
    await Promise.resolve()
    expect(s.field.focused()).toBe(0)
    expect(s.field.text()).toBe("typed")
    expect(s.field.text()).not.toBe("saved draft")
    expect(s.controller.field()).toBeUndefined()
    expect(s.controller.scrollBox()).toBeUndefined()
    expect(s.controller.scroller()).toBeUndefined()
    expect(s.controller.held()).toBeUndefined()
    expect(s.calls).toEqual(["remember:typed:43/10/100"])
  })

  test("dispose remembers the draft and reading place once and clears render refs", () => {
    const s = setup({}, turns("one"))
    s.field.composer.setText("typed draft")
    s.scroll.setScrollTop(42.6)
    s.controller.dispose()
    expect(s.calls).toEqual(["remember:typed draft:43/10/100"])
    expect(s.controller.field()).toBeUndefined()
    expect(s.controller.scrollBox()).toBeUndefined()
    expect(s.controller.scroller()).toBeUndefined()
    expect(s.controller.held()).toBeUndefined()
    s.controller.dispose()
    expect(s.calls).toEqual(["remember:typed draft:43/10/100"])
  })
})

describe("terminal dialog controller key intents and modal layer", () => {
  test("the modal layer mirrors the binding table with dialog group and gating", () => {
    const s = setup({}, turns("one"))
    const layer = s.controller.layer()
    expect(layer.mode).toBe("modal")
    expect(layer.priority).toBe(1)
    expect(layer.commands.map((command) => command.id)).toEqual(
      bindings(() => s.controller.mode()).map((binding) => binding.id),
    )
    expect(layer.commands.every((command) => command.group === "Dialog")).toBe(true)

    const clear = layer.commands.find((command) => command.intent === "clear")
    expect(clear?.enabled()).toBe(true)
    expect(clear?.bind).toBe("delete")
    s.field.composer.setText("typed")
    s.controller.onTyped()
    expect(s.controller.layer().commands.find((command) => command.intent === "clear")?.enabled()).toBe(false)
    expect(s.controller.layer().commands.find((command) => command.intent === "list")?.enabled()).toBe(true)
    expect(s.controller.layer().commands.find((command) => command.intent === "copy_thread")?.enabled()).toBe(true)

    const waiting = setup({}, { ...turns("one"), active: "next" })
    expect(
      waiting.controller
        .layer()
        .commands.find((command) => command.intent === "clear")
        ?.enabled(),
    ).toBe(false)
    expect(
      waiting.controller
        .layer()
        .commands.find((command) => command.intent === "copy_thread")
        ?.enabled(),
    ).toBe(true)
  })

  test("scroll intents move the scroller and prevent the default", () => {
    const s = setup({}, turns("one"))
    const cases: Array<[Intent, string]> = [
      ["page_up", "by:-1:viewport"],
      ["page_down", "by:1:viewport"],
      ["home", "to:0"],
      ["end", "to:100"],
    ]
    for (const [intent, expected] of cases) {
      const key = fakeEvent()
      s.controller.runIntent(intent, keyBinding, undefined, key.event)
      expect(key.prevented()).toBe(1)
      expect(s.scroll.calls.at(-1)).toBe(expected)
      expect(s.scroll.scrollTop()).toBe(
        expected === "by:-1:viewport" ? 0 : expected === "by:1:viewport" ? 10 : expected === "to:0" ? 0 : 100,
      )
    }
  })

  test("list and step-down intents open, close and close the window", () => {
    const s = setup()
    const list = bindingOf(s.controller, "list")
    const step = bindingOf(s.controller, "step_down")
    const open = fakeEvent()
    list.run(undefined, open.event)
    expect(s.controller.listed()).toBe(true)
    expect(open.prevented()).toBe(1)
    const close = fakeEvent()
    list.run(undefined, close.event)
    expect(s.controller.listed()).toBe(false)
    expect(close.prevented()).toBe(1)

    const windowClose = fakeEvent()
    s.controller.runIntent("step_down", step, undefined, windowClose.event)
    expect(s.calls).toEqual(["close"])
    expect(windowClose.prevented()).toBe(1)

    s.controller.openList()
    s.controller.runIntent("step_down", step, undefined, fakeEvent().event)
    expect(s.controller.listed()).toBe(false)
    expect(s.calls).toEqual(["close"])
  })

  test("clear, retry and copy intents respect text, selection and warning gating", () => {
    const failure = { message: "no answer", question: "question 0" }
    const s = setup({}, { paused: true, failure, ...turns("one") })
    const clear = bindingOf(s.controller, "clear")
    const retry = bindingOf(s.controller, "retry")

    s.field.composer.setText("draft")
    const blockedClear = fakeEvent()
    expect(s.controller.runIntent("clear", clear, undefined, blockedClear.event)).toBe(false)
    expect(blockedClear.prevented()).toBe(0)
    expect(s.controller.armed()).toBe(false)

    s.field.composer.setText("")
    const clearPress = fakeEvent()
    s.controller.runIntent("clear", clear, undefined, clearPress.event)
    expect(clearPress.prevented()).toBe(1)
    expect(s.controller.armed()).toBe(true)
    s.controller.onRelease({ name: "delete" })
    const clearConfirm = fakeEvent()
    s.controller.runIntent("clear", clear, undefined, clearConfirm.event)
    expect(clearConfirm.prevented()).toBe(1)
    expect(s.controller.armed()).toBe(false)
    expect(s.calls).toContain("clear")

    s.controller.onRelease({ name: "escape" })
    const blockedRetry = fakeEvent()
    s.field.composer.setText("draft")
    expect(s.controller.runIntent("retry", retry, undefined, blockedRetry.event)).toBe(false)
    expect(blockedRetry.prevented()).toBe(0)
    s.field.composer.setText("")
    const allowedRetry = fakeEvent()
    s.controller.runIntent("retry", retry, undefined, allowedRetry.event)
    expect(allowedRetry.prevented()).toBe(1)
    expect(s.calls).toContain("retry")

    const allowedCopy = setup({}, turns("one"))
    const copyBinding = bindingOf(allowedCopy.controller, "copy_thread")
    const copyKey = fakeEvent()
    allowedCopy.controller.onRelease({ name: "delete" })
    allowedCopy.controller.runIntent("copy_thread", copyBinding, undefined, copyKey.event)
    expect(copyKey.prevented()).toBe(1)
    expect(allowedCopy.calls).toContain("copy")

    const blockedCopy = setup({ selecting: () => true }, turns("one"))
    const blockedCopyKey = fakeEvent()
    blockedCopy.controller.runIntent("copy_thread", bindingOf(blockedCopy.controller, "copy_thread"), undefined, blockedCopyKey.event)
    expect(blockedCopyKey.prevented()).toBe(1)
    expect(blockedCopy.calls).not.toContain("copy")
  })

  test("recall intents move through the composer then the asked list", () => {
    const s = setup({}, { asked: ["older", "newest"] })
    s.field.composer.setText("draft")
    s.field.setCursor(0)
    const older = bindingOf(s.controller, "recall_older")
    const newer = bindingOf(s.controller, "recall_newer")

    s.controller.runIntent("recall_older", older, undefined, fakeEvent().event)
    expect(s.field.text()).toBe("newest")
    expect(s.field.cursor()).toBe(0)

    s.field.setCursor(s.field.text().length)
    s.controller.runIntent("recall_newer", newer, undefined, fakeEvent().event)
    expect(s.field.text()).toBe("draft")
    expect(s.field.cursor()).toBe("draft".length)
  })

  test("recall walks a moving cursor before taking the key", () => {
    const s = setup({}, { asked: ["older"] })
    s.field.composer.setText("line")
    s.field.setCursor(2)
    s.field.moveUpChanges(1)
    const older = bindingOf(s.controller, "recall_older")
    const key = fakeEvent()
    s.controller.runIntent("recall_older", older, undefined, key.event)
    expect(s.field.moves).toEqual(["up"])
    expect(s.field.cursor()).toBe(1)
    expect(s.field.text()).toBe("line")

    s.field.setCursor(2)
    s.field.composer.setText("line")
    s.field.setCursor(2)
    s.controller.runIntent("recall_older", older, undefined, fakeEvent().event)
    expect(s.field.text()).toBe("line")
    expect(s.field.cursor()).toBe(0)
  })

  test("quick prompt intents wrap, ask the pick and close the list", () => {
    const s = setup()
    s.controller.openList()
    s.controller.runIntent("choose_up", bindingOf(s.controller, "choose_up"), undefined, fakeEvent().event)
    expect(s.controller.chosen()).toBe(QUICK_PROMPTS.length - 1)
    s.controller.runIntent("choose_down", bindingOf(s.controller, "choose_down"), undefined, fakeEvent().event)
    expect(s.controller.chosen()).toBe(0)
    const choose = fakeEvent()
    s.controller.runIntent("choose", bindingOf(s.controller, "choose"), undefined, choose.event)
    expect(choose.prevented()).toBe(1)
    expect(s.controller.listed()).toBe(false)
    expect(s.calls).toEqual([`ask:${QUICK_PROMPTS[0]}`])

    s.controller.openList()
    const close = fakeEvent()
    s.controller.runIntent("close_list", bindingOf(s.controller, "close_list"), undefined, close.event)
    expect(close.prevented()).toBe(1)
    expect(s.controller.listed()).toBe(false)

    const queue = fakeEvent()
    s.controller.runIntent("queue", { ...keyBinding, intent: "queue" }, undefined, queue.event)
    expect(queue.prevented()).toBe(0)
  })
})

describe("terminal dialog controller submit", () => {
  test("submitting through the shared controller clears only a real question", () => {
    const s = setup()
    s.field.composer.setText("  \t ")
    s.controller.submit(s.field.text())
    expect(s.field.text()).toBe("  \t ")
    expect(s.calls).toEqual([])

    s.field.composer.setText("what changed?")
    s.controller.submit(s.field.text())
    expect(s.field.text()).toBe("")
    expect(s.calls).toEqual(["ask:what changed?"])
  })
})

describe("terminal dialog controller frame and labels", () => {
  test("frame typing reads the field text and height without a signal", () => {
    const s = setup()
    s.field.composer.setText("typed")
    s.field.setHeight(3)
    s.controller.frameTyped()
    expect(s.controller.typed()).toBe(true)
    expect(s.controller.composerRows()).toBe(3)
    s.field.composer.setText("")
    s.controller.frameTyped()
    expect(s.controller.typed()).toBe(false)
  })

  test("frame hold uses the attached anchor and clear drops the held anchor", () => {
    const s = setup({}, turns("x".repeat(400)))
    s.scroll.setScrollTop(90)
    s.controller.frameHold()
    expect(s.controller.view().hold).toBe(true)
    s.controller.pressClear()
    s.controller.releaseClear()
    s.controller.pressClear()
    expect(s.controller.held()).toBeUndefined()
    expect(s.calls).toContain("clear")
  })

  test("a settled shorter transcript restores the saved reading place", async () => {
    const saved = { top: 70, height: 10, scrollHeight: 100 }
    const s = setup({}, { place: saved })
    s.scroll.setScrollHeight(60)
    s.controller.mount()
    await Promise.resolve()
    expect(s.controller.view().place).toEqual(saved)
    expect(s.scroll.scrollTop()).toBe(0)

    s.controller.frameHold()
    expect(s.controller.view().place).toBeUndefined()
    expect(s.scroll.scrollTop()).toBe(50)
  })

  test("header and footer labels come from the controller state and width", () => {
    const s = setup({ modelName: () => "gpt-test", reasoning: () => "on" }, turns("one", "two"))
    s.controller.setWidth(80)
    expect(s.controller.placeholder()).toBe("ask a side question")
    expect(s.controller.countText()).toBe("2 answered")
    expect(s.controller.footer().copy).toBe("copy thread")
    expect(s.controller.confirmText()).toContain("delete again to clear 2 questions")
    expect(s.controller.header().count).toBe("2 answered")
    expect(s.controller.header().reasoning).toBe("reasoning as is")
    expect(s.controller.thinkingText()).toBe("gpt-test is thinking...")
    expect(s.controller.heights().maxHeight).toBeGreaterThan(0)

    s.controller.setWidth(12)
    expect(s.controller.confirmText()).toBe("delete again")
    expect(s.controller.footer().hints).toEqual([])

    s.controller.setWidth(80)
    s.controller.openList()
    expect(s.controller.header().marker).toBe("▾ 6 quick prompts")
    expect(s.controller.listRoom()).toBeGreaterThan(0)
    expect(s.controller.card().rows).toBeGreaterThan(0)
    expect(s.controller.heights().minHeight).toBeGreaterThan(0)

    const noModel = setup({}, turns("one"))
    expect(noModel.controller.thinkingText()).toBe("thinking...")
  })
})
