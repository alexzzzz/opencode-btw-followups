import { describe, expect, test } from "bun:test"
import {
  createDesktopDialogController,
  type DesktopDialogOptions,
  type DesktopField,
  type DesktopHeld,
  type DesktopKeyEvent,
  type DesktopScroller,
  type FrameScheduler,
  type ResizeWatcher,
} from "../src/desktop-controller.ts"
import { QUICK_PROMPTS } from "../src/quick.ts"
import { EMPTY, type SideState } from "../src/state.ts"

const state = (changes: Partial<SideState> = {}): SideState => ({ ...EMPTY, ...changes })

const turns = (...answers: string[]) => ({
  turns: answers.map((answer, index) => ({
    turn: { question: `question ${index}`, answer },
    spokenAt: 0,
  })),
})

const visualRowPositions = (text: string, wrap: number) => {
  const rows: number[] = []
  let row = 0
  let column = 0
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char === "\n") {
      rows[index] = row
      row += 1
      column = 0
      continue
    }
    if (column >= wrap) {
      row += 1
      column = 0
    }
    rows[index] = row
    column += 1
  }
  rows[text.length] = row
  return { rows, count: row + 1 }
}

const fakeField = (text = "", wrap = Number.POSITIVE_INFINITY) => {
  let value = text
  let selectionStart = value.length
  let selectionEnd = value.length
  let focused = 0
  let columns = wrap
  const visual = (offset: number) => {
    const positions = visualRowPositions(value, columns)
    const clamped = Math.max(0, Math.min(offset, value.length))
    return { row: positions.rows[clamped] ?? positions.count - 1, count: positions.count }
  }
  const field: DesktopField = {
    get value() {
      return value
    },
    set value(next: string) {
      value = next
    },
    get selectionStart() {
      return selectionStart
    },
    get selectionEnd() {
      return selectionEnd
    },
    focus() {
      focused += 1
    },
    setSelectionRange(start: number, end: number) {
      selectionStart = start
      selectionEnd = end
    },
    isFirstVisualRow(offset: number) {
      return visual(offset).row === 0
    },
    isLastVisualRow(offset: number) {
      const at = visual(offset)
      return at.row === at.count - 1
    },
  }
  return {
    field,
    value: () => value,
    setValue: (next: string) => {
      value = next
      selectionStart = next.length
      selectionEnd = next.length
    },
    setSelection: (start: number, end = start) => {
      selectionStart = start
      selectionEnd = end
    },
    setWrap: (next: number) => {
      columns = next
    },
    selection: () => ({ start: selectionStart, end: selectionEnd }),
    focused: () => focused,
  }
}

const fakeScroller = (
  start: { scrollTop?: number; clientHeight?: number; scrollHeight?: number; top?: number } = {},
) => {
  let scrollTop = start.scrollTop ?? 0
  let clientHeight = start.clientHeight ?? 10
  let scrollHeight = start.scrollHeight ?? 100
  const top = start.top ?? 0
  let inner: unknown = null
  const scroller: DesktopScroller = {
    get scrollTop() {
      return scrollTop
    },
    set scrollTop(next: number) {
      scrollTop = next
    },
    get clientHeight() {
      return clientHeight
    },
    get scrollHeight() {
      return scrollHeight
    },
    get firstElementChild() {
      return inner
    },
    getBoundingClientRect: () => ({ top }),
  }
  return {
    scroller,
    scrollTop: () => scrollTop,
    setScrollTop: (next: number) => {
      scrollTop = next
    },
    setScrollHeight: (next: number) => {
      scrollHeight = next
    },
    setClientHeight: (next: number) => {
      clientHeight = next
    },
    setInner: (next: unknown) => {
      inner = next
    },
  }
}

const fakeHeld = (top = 40) => {
  let connected = true
  let y = top
  const held: DesktopHeld = {
    get isConnected() {
      return connected
    },
    getBoundingClientRect: () => ({ top: y }),
  }
  return {
    held,
    setConnected: (next: boolean) => {
      connected = next
    },
    setTop: (next: number) => {
      y = next
    },
  }
}

const fakeRevealTimer = () => {
  let task: (() => void) | undefined
  const timer = {
    every(_ms: number, tick: () => void) {
      task = tick
      return () => {
        task = undefined
      }
    },
  }
  return {
    timer,
    tick() {
      const current = task
      if (current) current()
    },
    running: () => task !== undefined,
  }
}

const fakeFrames = () => {
  let nextId = 1
  const pending = new Map<number, () => void>()
  const callbacks = new Map<number, () => void>()
  const cancelled: number[] = []
  const frames: FrameScheduler = {
    request(run) {
      const id = nextId++
      pending.set(id, run)
      callbacks.set(id, run)
      return id
    },
    cancel(id) {
      cancelled.push(id)
      pending.delete(id)
    },
  }
  return {
    frames,
    pendingCount: () => pending.size,
    pendingIds: () => [...pending.keys()],
    cancelled,
    runNext() {
      const first = pending.entries().next()
      if (first.done) return false
      const [id, run] = first.value
      pending.delete(id)
      run()
      return true
    },
    runId(id: number) {
      const run = pending.get(id)
      if (!run) return false
      pending.delete(id)
      run()
      return true
    },
    fire(id: number) {
      callbacks.get(id)?.()
    },
    lastId: () => nextId - 1,
  }
}

const fakeResize = () => {
  let active: { element: DesktopScroller; onResize: () => void } | undefined
  let disconnected = 0
  const observeResize: ResizeWatcher = (element, onResize) => {
    active = { element, onResize }
    return () => {
      disconnected += 1
      active = undefined
    }
  }
  return {
    observeResize,
    trigger: () => active?.onResize(),
    observing: () => active !== undefined,
    element: () => active?.element,
    disconnected: () => disconnected,
  }
}

const fakeEvent = (key: string, changes: Partial<Omit<DesktopKeyEvent, "key">> = {}) => {
  let prevented = 0
  let stopped = 0
  let immediate = 0
  const event: DesktopKeyEvent = {
    key,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    preventDefault: () => {
      prevented += 1
    },
    stopPropagation: () => {
      stopped += 1
    },
    stopImmediatePropagation: () => {
      immediate += 1
    },
    ...changes,
  }
  return {
    event,
    prevented: () => prevented,
    stopped: () => stopped,
    immediate: () => immediate,
  }
}

const clearClock = () => {
  let time = 0
  let order = 0
  const tasks: Array<{ at: number; order: number; run: () => void; cancelled: boolean }> = []
  const timer = {
    now: () => time,
    after(ms: number, run: () => void) {
      const task = { at: time + ms, order: order++, run, cancelled: false }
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

let desktopId = 0

const setup = (
  changes: Partial<DesktopDialogOptions> = {},
  initial: Partial<SideState> = {},
) => {
  desktopId += 1
  let current: SideState = state(initial)
  let selecting = false
  let model: string | undefined = undefined
  const calls: string[] = []
  const field = fakeField()
  const scroll = fakeScroller()
  const anchor = fakeHeld()
  const queue = fakeFrames()
  const resize = fakeResize()
  const reveal = fakeRevealTimer()
  const clear = clearClock()
  const options: DesktopDialogOptions = {
    sessionID: `desktop-controller-${desktopId}`,
    state: () => current,
    selecting: () => selecting,
    modelName: () => model,
    reasoning: () => "on",
    ask: (question) => calls.push(`ask:${question}`),
    retry: () => calls.push("retry"),
    clear: () => calls.push("clear"),
    copy: () => calls.push("copy"),
    close: () => calls.push("close"),
    onClosed: (draft, place) =>
      calls.push(
        `closed:${draft}:${place ? `${place.top}/${place.height}/${place.scrollHeight}` : "none"}`,
      ),
    revealTimer: reveal.timer,
    clearTimer: clear.timer,
    ...changes,
    frames: changes.frames ?? queue.frames,
    observeResize: changes.observeResize ?? resize.observeResize,
  }
  const controller = createDesktopDialogController(options)
  controller.attachField(field.field)
  controller.attachScroller(scroll.scroller)
  controller.attachHeld(anchor.held)
  return {
    controller,
    field,
    scroll,
    anchor,
    queue,
    resize,
    reveal,
    clear,
    calls,
    options,
    setState: (next: SideState) => {
      current = next
    },
    setSelecting: (value: boolean) => {
      selecting = value
    },
    setModel: (name: string | undefined) => {
      model = name
    },
  }
}

describe("desktop dialog controller mount and frames", () => {
  test("mount defers focus and draft, runs one start frame and stays idle", async () => {
    const s = setup({}, { draft: "saved draft" })
    s.controller.mount()
    expect(s.queue.pendingCount()).toBe(1)
    const start = s.queue.pendingIds()[0]!
    expect(s.field.focused()).toBe(0)
    await Promise.resolve()
    expect(s.field.focused()).toBe(1)
    expect(s.field.value()).toBe("saved draft")
    expect(s.controller.typed()).toBe(true)

    expect(s.queue.runId(start)).toBe(true)
    expect(s.resize.observing()).toBe(true)
    expect(s.resize.element()).toBe(s.scroll.scroller)
    expect(s.controller.needsFrame()).toBe(false)
    expect(s.queue.pendingCount()).toBe(0)

    s.controller.scheduleFrame()
    expect(s.queue.pendingCount()).toBe(1)
    expect(s.queue.runNext()).toBe(true)
    expect(s.queue.pendingCount()).toBe(0)
  })

  test("a playing answer reschedules frames until the reveal completes", async () => {
    const s = setup({}, turns("hello"))
    s.controller.mount()
    await Promise.resolve()
    const start = s.queue.pendingIds()[0]!
    s.scroll.setScrollTop(90)
    s.anchor.setTop(90)
    s.queue.runId(start)
    expect(s.controller.needsFrame()).toBe(true)
    expect(s.queue.pendingCount()).toBe(1)
    const next = s.queue.pendingIds()[0]!
    s.queue.runId(next)
    expect(s.queue.pendingCount()).toBe(1)

    for (let index = 0; index < 4; index += 1) s.reveal.tick()
    expect(s.controller.playingTurn()).toBeUndefined()
    expect(s.queue.runNext()).toBe(true)
    expect(s.controller.needsFrame()).toBe(false)
    expect(s.queue.pendingCount()).toBe(0)
  })

  test("resize observation schedules a frame and disposal disconnects it", async () => {
    const s = setup()
    s.controller.mount()
    await Promise.resolve()
    s.queue.runId(s.queue.pendingIds()[0]!)
    expect(s.queue.pendingCount()).toBe(0)

    s.resize.trigger()
    expect(s.queue.pendingCount()).toBe(1)
    s.queue.runNext()
    expect(s.queue.pendingCount()).toBe(0)

    s.controller.dispose()
    expect(s.resize.disconnected()).toBe(1)
    expect(s.resize.observing()).toBe(false)
  })

  test("disposal cancels the pending frame, ignores stale callbacks and clears render refs", async () => {
    const s = setup({}, { draft: "saved" })
    s.controller.mount()
    const start = s.queue.pendingIds()[0]!
    s.controller.dispose()
    expect(s.queue.cancelled).toContain(start)
    expect(s.queue.pendingCount()).toBe(0)
    expect(s.controller.scroller()).toBeUndefined()
    expect(s.controller.held()).toBeUndefined()
    expect(s.controller.field()).toBeUndefined()

    s.queue.fire(start)
    s.controller.scheduleFrame()
    s.controller.onAnswerCount(2)
    await Promise.resolve()
    expect(s.queue.pendingCount()).toBe(0)
    expect(s.field.focused()).toBe(0)
    expect(s.field.value()).toBe("")
  })

  test("an answer count while live schedules a frame", async () => {
    const s = setup()
    s.controller.mount()
    await Promise.resolve()
    s.queue.runId(s.queue.pendingIds()[0]!)
    expect(s.queue.pendingCount()).toBe(0)
    s.setState(state(turns("one")))
    s.controller.onAnswerCount(1)
    expect(s.queue.pendingCount()).toBe(0)
    await Promise.resolve()
    expect(s.queue.pendingCount()).toBe(1)
  })

  test("a frame follows a grown transcript to the bottom", async () => {
    const s = setup()
    s.controller.mount()
    await Promise.resolve()
    s.scroll.setScrollTop(90)
    s.queue.runId(s.queue.pendingIds()[0]!)
    expect(s.queue.pendingCount()).toBe(0)
    s.scroll.setScrollHeight(140)
    s.controller.scheduleFrame()
    expect(s.queue.pendingCount()).toBe(1)
    s.queue.runNext()
    expect(s.scroll.scrollTop()).toBe(130)
    expect(s.queue.pendingCount()).toBe(1)
    s.queue.runNext()
    expect(s.queue.pendingCount()).toBe(0)
  })

  test("a settled shorter transcript restores the clamped top and stops requesting frames", async () => {
    const s = setup({}, { place: { top: 70, height: 10, scrollHeight: 100 } })
    s.scroll.setScrollHeight(60)
    s.controller.mount()
    await Promise.resolve()
    s.queue.runId(s.queue.pendingIds()[0]!)
    expect(s.queue.pendingCount()).toBe(1)
    expect(s.controller.needsFrame()).toBe(true)

    s.queue.runNext()
    expect(s.scroll.scrollTop()).toBe(50)
    expect(s.controller.view().place).toBeUndefined()
    expect(s.controller.needsFrame()).toBe(false)
    s.queue.runNext()
    expect(s.queue.pendingCount()).toBe(0)
  })

  test("a settled shorter bottom follows a later grown transcript to the bottom again", async () => {
    const s = setup({}, { place: { top: 90, height: 10, scrollHeight: 100 } })
    s.scroll.setScrollHeight(60)
    s.controller.mount()
    await Promise.resolve()
    s.queue.runId(s.queue.pendingIds()[0]!)
    s.queue.runNext()
    expect(s.scroll.scrollTop()).toBe(50)
    expect(s.controller.view().place).toBeUndefined()
    s.queue.runNext()
    expect(s.queue.pendingCount()).toBe(0)

    s.scroll.setScrollHeight(140)
    s.controller.scheduleFrame()
    s.queue.runNext()
    expect(s.scroll.scrollTop()).toBe(130)
    s.queue.runNext()
    expect(s.queue.pendingCount()).toBe(0)
  })

  test("the default frame and resize adapters use host animation frames and ResizeObserver", async () => {
    const globals = globalThis as unknown as {
      requestAnimationFrame?: (callback: () => void) => number
      cancelAnimationFrame?: (id: number) => void
      ResizeObserver?: new (callback: () => void) => {
        observe(target: unknown): void
        disconnect(): void
      }
    }
    const original = {
      requestAnimationFrame: globals.requestAnimationFrame,
      cancelAnimationFrame: globals.cancelAnimationFrame,
      ResizeObserver: globals.ResizeObserver,
    }
    let rafCallback: (() => void) | undefined
    const requests: number[] = []
    const cancelled: number[] = []
    let nextRaf = 1
    let observerCallback: (() => void) | undefined
    const observed: unknown[] = []
    let disconnected = 0
    globals.requestAnimationFrame = (run) => {
      const id = nextRaf++
      requests.push(id)
      rafCallback = run
      return id
    }
    globals.cancelAnimationFrame = (id) => {
      cancelled.push(id)
    }
    globals.ResizeObserver = class {
      constructor(callback: () => void) {
        observerCallback = callback
      }
      observe(target: unknown) {
        observed.push(target)
      }
      disconnect() {
        disconnected += 1
      }
    }
    try {
      const field = fakeField()
      const scroll = fakeScroller()
      const inner = { fake: "inner" }
      scroll.setInner(inner)
      const controller = createDesktopDialogController({
        sessionID: "desktop-default-adapters",
        state: () => state(),
        selecting: () => false,
        modelName: () => undefined,
        reasoning: () => "on",
        ask: () => {},
        retry: () => {},
        clear: () => {},
        copy: () => {},
        close: () => {},
        onClosed: () => {},
      })
      controller.attachField(field.field)
      controller.attachScroller(scroll.scroller)
      controller.mount()
      expect(requests).toEqual([1])
      expect(field.focused()).toBe(0)
      await Promise.resolve()
      expect(field.focused()).toBe(1)
      rafCallback?.()
      expect(observed).toEqual([scroll.scroller, inner])
      expect(observerCallback).toBeDefined()
      observerCallback?.()
      expect(requests).toEqual([1, 2])
      controller.dispose()
      expect(cancelled).toEqual([2])
      expect(disconnected).toBe(1)
    } finally {
      if (original.requestAnimationFrame === undefined) delete globals.requestAnimationFrame
      else globals.requestAnimationFrame = original.requestAnimationFrame
      if (original.cancelAnimationFrame === undefined) delete globals.cancelAnimationFrame
      else globals.cancelAnimationFrame = original.cancelAnimationFrame
      if (original.ResizeObserver === undefined) delete globals.ResizeObserver
      else globals.ResizeObserver = original.ResizeObserver
    }
  })

  test("dispose saves the draft and reading place once", () => {
    const s = setup({}, turns("one"))
    s.field.setValue("typed draft")
    s.scroll.setScrollTop(42.6)
    s.scroll.setClientHeight(11)
    s.scroll.setScrollHeight(120)
    s.controller.dispose()
    expect(s.calls).toEqual(["closed:typed draft:43/11/120"])
    s.controller.dispose()
    expect(s.calls).toEqual(["closed:typed draft:43/11/120"])
  })

  test("a recalled question that was not asked is not saved as the draft", () => {
    const s = setup({}, { asked: ["asked question"], ...turns("answer") })
    const up = fakeEvent("ArrowUp")
    s.controller.onFieldKeyDown(up.event)
    expect(s.field.value()).toBe("asked question")
    s.controller.dispose()
    expect(s.calls).toEqual(["closed::0/10/100"])
  })

  test("deferred field focus does nothing after disposal", async () => {
    const s = setup({}, { draft: "saved" })
    s.controller.mount()
    s.controller.dispose()
    await Promise.resolve()
    expect(s.field.focused()).toBe(0)
    expect(s.field.value()).toBe("")
  })
})

describe("desktop dialog controller scroll", () => {
  test("scroll to end moves the box, ignores its own scroll event, then reads a hand scroll", () => {
    const s = setup({}, turns("one", "two"))
    s.controller.scrollToEnd()
    expect(s.scroll.scrollTop()).toBe(90)
    expect(s.controller.view().above).toBe(90)
    expect(s.controller.view().below).toBe(0)
    expect(s.queue.pendingCount()).toBe(1)
    const suppress = s.queue.pendingIds()[0]!

    s.scroll.setScrollTop(0)
    s.controller.onScroll()
    expect(s.controller.view().above).toBe(90)

    s.queue.runId(suppress)
    s.scroll.setScrollTop(50)
    s.controller.onScroll()
    expect(s.controller.view().above).toBe(50)
    expect(s.controller.view().below).toBe(40)
  })
})

describe("desktop dialog controller composer keys", () => {
  test("plain Enter submits the question and clears the field", () => {
    const s = setup()
    s.field.setValue("what changed?")
    s.controller.onInput()
    expect(s.controller.typed()).toBe(true)
    const enter = fakeEvent("Enter")
    s.controller.onFieldKeyDown(enter.event)
    expect(enter.prevented()).toBe(1)
    expect(s.field.value()).toBe("")
    expect(s.controller.typed()).toBe(false)
    expect(s.calls).toEqual(["ask:what changed?"])
  })

  test("plain Enter on an empty or whitespace-only field leaves the warning, field and scroll alone", () => {
    for (const draft of ["", "  \n\t "]) {
      const s = setup({}, turns("answer"))
      s.field.setValue(draft)
      s.controller.onInput()
      s.controller.pressClear()
      s.scroll.setScrollTop(20)
      const typed = s.controller.typed()
      const enter = fakeEvent("Enter")
      s.controller.onFieldKeyDown(enter.event)
      expect(enter.prevented()).toBe(1)
      expect(s.controller.armed()).toBe(true)
      expect(s.controller.typed()).toBe(typed)
      expect(s.field.value()).toBe(draft)
      expect(s.scroll.scrollTop()).toBe(20)
      expect(s.calls).toEqual([])
    }
  })

  test("plain Enter on an empty field retries a failed question instead of submitting", () => {
    const failure = { message: "no answer", question: "question 0" }
    const s = setup({}, { paused: true, failure, ...turns("answer") })
    const enter = fakeEvent("Enter")
    s.controller.onFieldKeyDown(enter.event)
    expect(enter.prevented()).toBe(1)
    expect(s.calls).toEqual(["retry"])
    expect(s.field.value()).toBe("")
  })

  test("modified Enter passes through with no submit", () => {
    for (const modifier of ["shiftKey", "ctrlKey", "altKey", "metaKey"] as const) {
      const s = setup()
      s.field.setValue("line one")
      const enter = fakeEvent("Enter", { [modifier]: true })
      s.controller.onFieldKeyDown(enter.event)
      expect(enter.prevented()).toBe(0)
      expect(s.field.value()).toBe("line one")
      expect(s.calls).toEqual([])
    }
  })

  test("Enter while the quick list is open passes to the list", () => {
    const s = setup()
    s.field.setValue("typed")
    s.controller.openList()
    const enter = fakeEvent("Enter")
    s.controller.onFieldKeyDown(enter.event)
    expect(enter.prevented()).toBe(0)
    expect(s.field.value()).toBe("typed")
    expect(s.calls).toEqual([])
  })

  test("a wrapped single-line draft moves by visual row and jumps only at the visual edges", () => {
    const s = setup({}, { asked: ["older"] })
    s.field.setWrap(20)
    s.field.setValue("a".repeat(400))
    s.field.setSelection(250)
    const up = fakeEvent("ArrowUp")
    s.controller.onFieldKeyDown(up.event)
    expect(up.prevented()).toBe(0)
    expect(s.field.selection()).toEqual({ start: 250, end: 250 })

    const down = fakeEvent("ArrowDown")
    s.controller.onFieldKeyDown(down.event)
    expect(down.prevented()).toBe(0)
    expect(s.field.selection()).toEqual({ start: 250, end: 250 })

    s.field.setSelection(5)
    const firstRow = fakeEvent("ArrowUp")
    s.controller.onFieldKeyDown(firstRow.event)
    expect(firstRow.prevented()).toBe(1)
    expect(s.field.selection()).toEqual({ start: 0, end: 0 })

    s.field.setSelection(395)
    const lastRow = fakeEvent("ArrowDown")
    s.controller.onFieldKeyDown(lastRow.event)
    expect(lastRow.prevented()).toBe(1)
    expect(s.field.selection()).toEqual({ start: 400, end: 400 })

    s.field.setSelection(0)
    const recall = fakeEvent("ArrowUp")
    s.controller.onFieldKeyDown(recall.event)
    expect(recall.prevented()).toBe(1)
    expect(s.field.value()).toBe("older")
    expect(s.field.selection()).toEqual({ start: 0, end: 0 })

    s.field.setSelection("older".length)
    const restore = fakeEvent("ArrowDown")
    s.controller.onFieldKeyDown(restore.event)
    expect(restore.prevented()).toBe(1)
    expect(s.field.value()).toBe("a".repeat(400))
    expect(s.field.selection()).toEqual({ start: 400, end: 400 })
  })

  test("ArrowUp recalls older questions at the start and moves to the visual-line start otherwise", () => {
    const s = setup({}, { asked: ["older", "newest"] })
    s.field.setValue("draft")
    s.field.setSelection(0)
    const first = fakeEvent("ArrowUp")
    s.controller.onFieldKeyDown(first.event)
    expect(first.prevented()).toBe(1)
    expect(s.field.value()).toBe("newest")
    expect(s.field.selection()).toEqual({ start: 0, end: 0 })
    expect(s.controller.typed()).toBe(true)

    const selected = setup({}, { asked: ["older"] })
    selected.field.setValue("draft")
    selected.field.setSelection(0, 2)
    const withSelection = fakeEvent("ArrowUp")
    selected.controller.onFieldKeyDown(withSelection.event)
    expect(withSelection.prevented()).toBe(0)
    expect(selected.field.value()).toBe("draft")

    const firstLine = setup()
    firstLine.field.setValue("abc")
    firstLine.field.setSelection(1)
    const jump = fakeEvent("ArrowUp")
    firstLine.controller.onFieldKeyDown(jump.event)
    expect(jump.prevented()).toBe(1)
    expect(firstLine.field.selection()).toEqual({ start: 0, end: 0 })

    const laterLine = setup()
    laterLine.field.setValue("one\ntwo")
    laterLine.field.setSelection(6)
    const lineMove = fakeEvent("ArrowUp")
    laterLine.controller.onFieldKeyDown(lineMove.event)
    expect(lineMove.prevented()).toBe(0)
    expect(laterLine.field.selection()).toEqual({ start: 6, end: 6 })
  })

  test("ArrowDown recalls newer questions at the end and moves to the visual-line end otherwise", () => {
    const s = setup({}, { asked: ["older"] })
    s.field.setValue("draft")
    s.field.setSelection(0)
    const first = fakeEvent("ArrowUp")
    s.controller.onFieldKeyDown(first.event)
    expect(s.field.value()).toBe("older")
    s.field.setSelection(5, 5)
    const back = fakeEvent("ArrowDown")
    s.controller.onFieldKeyDown(back.event)
    expect(back.prevented()).toBe(1)
    expect(s.field.value()).toBe("draft")
    expect(s.field.selection()).toEqual({ start: 5, end: 5 })

    const lastLine = setup()
    lastLine.field.setValue("one\ntwo")
    lastLine.field.setSelection(4)
    const jump = fakeEvent("ArrowDown")
    lastLine.controller.onFieldKeyDown(jump.event)
    expect(jump.prevented()).toBe(1)
    expect(lastLine.field.selection()).toEqual({ start: 7, end: 7 })

    const earlierLine = setup()
    earlierLine.field.setValue("one\ntwo")
    earlierLine.field.setSelection(1)
    const lineMove = fakeEvent("ArrowDown")
    earlierLine.controller.onFieldKeyDown(lineMove.event)
    expect(lineMove.prevented()).toBe(0)
    expect(earlierLine.field.selection()).toEqual({ start: 1, end: 1 })

    const selected = setup({}, { asked: ["older"] })
    selected.field.setValue("draft")
    selected.field.setSelection(1, 3)
    const withSelection = fakeEvent("ArrowDown")
    selected.controller.onFieldKeyDown(withSelection.event)
    expect(withSelection.prevented()).toBe(0)
  })

  test("arrows pass to the quick list while it is open", () => {
    const s = setup({}, { asked: ["older"] })
    s.controller.openList()
    s.field.setValue("draft")
    s.field.setSelection(0)
    const up = fakeEvent("ArrowUp")
    s.controller.onFieldKeyDown(up.event)
    expect(up.prevented()).toBe(0)
    expect(s.field.value()).toBe("draft")
  })

  test("IME composition ignores Enter, arrows and Delete", () => {
    const s = setup({}, turns("answer"))
    s.field.setValue("composing")
    const enter = fakeEvent("Enter", { isComposing: true })
    s.controller.onFieldKeyDown(enter.event)
    const up = fakeEvent("ArrowUp", { isComposing: true })
    s.controller.onFieldKeyDown(up.event)
    const down = fakeEvent("ArrowDown", { isComposing: true })
    s.controller.onFieldKeyDown(down.event)
    const deleteKey = fakeEvent("Delete", { isComposing: true })
    s.controller.onFieldKeyDown(deleteKey.event)
    expect(enter.prevented()).toBe(0)
    expect(up.prevented()).toBe(0)
    expect(down.prevented()).toBe(0)
    expect(deleteKey.prevented()).toBe(0)
    expect(s.controller.armed()).toBe(false)
    expect(s.calls).toEqual([])
  })

  test("plain Delete clears only an empty idle unlisted composer after confirmation", () => {
    const s = setup({}, turns("answer"))
    const first = fakeEvent("Delete", { repeat: false })
    s.controller.onFieldKeyDown(first.event)
    expect(first.prevented()).toBe(1)
    expect(s.controller.armed()).toBe(true)
    expect(s.calls).toEqual([])
    const keyUp = fakeEvent("Delete")
    s.controller.onRootKeyUp(keyUp.event)
    const repeated = fakeEvent("Delete", { repeat: true })
    s.controller.onFieldKeyDown(repeated.event)
    expect(s.controller.armed()).toBe(true)
    expect(s.calls).toEqual([])
    const second = fakeEvent("Delete", { repeat: false })
    s.controller.onFieldKeyDown(second.event)
    expect(second.prevented()).toBe(1)
    expect(s.controller.armed()).toBe(false)
    expect(s.calls).toEqual(["clear"])
  })

  test("Delete with text, a modifier or a disabled mode stays a forward delete", () => {
    const withText = setup({}, turns("answer"))
    withText.field.setValue("text")
    const typedDelete = fakeEvent("Delete")
    withText.controller.onFieldKeyDown(typedDelete.event)
    expect(typedDelete.prevented()).toBe(0)
    expect(withText.controller.armed()).toBe(false)

    const modified = setup({}, turns("answer"))
    for (const modifier of ["ctrlKey", "shiftKey", "altKey", "metaKey"] as const) {
      const key = fakeEvent("Delete", { [modifier]: true })
      modified.controller.onFieldKeyDown(key.event)
      expect(key.prevented()).toBe(0)
      expect(modified.controller.armed()).toBe(false)
    }

    const waiting = setup({}, { ...turns("answer"), active: "next" })
    const waitingDelete = fakeEvent("Delete")
    waiting.controller.onFieldKeyDown(waitingDelete.event)
    expect(waitingDelete.prevented()).toBe(0)
    expect(waiting.controller.armed()).toBe(false)

    const listed = setup({}, turns("answer"))
    listed.controller.openList()
    const listedDelete = fakeEvent("Delete")
    listed.controller.onFieldKeyDown(listedDelete.event)
    expect(listedDelete.prevented()).toBe(0)
    expect(listed.controller.armed()).toBe(false)

    const emptied = setup({}, turns("answer"))
    emptied.field.setValue("text")
    emptied.controller.onInput()
    emptied.field.setValue("")
    const emptiedDelete = fakeEvent("Delete")
    emptied.controller.onFieldKeyDown(emptiedDelete.event)
    expect(emptiedDelete.prevented()).toBe(0)
    expect(emptied.controller.armed()).toBe(false)
  })

  test("input updates typed state, closes the list and disarms a warning over text", () => {
    const s = setup({}, turns("answer"))
    s.controller.openList()
    expect(s.field.focused()).toBe(1)
    s.field.setValue("typed")
    s.controller.onInput()
    expect(s.controller.typed()).toBe(true)
    expect(s.controller.listed()).toBe(false)
    expect(s.field.focused()).toBe(2)

    s.controller.clearClick()
    expect(s.controller.armed()).toBe(true)
    s.controller.onInput()
    expect(s.controller.armed()).toBe(false)
  })
})

describe("desktop dialog controller root and quick list keys", () => {
  test("root Ctrl+Up toggles the list and Ctrl+Down closes the list or the window", () => {
    const s = setup()
    const open = fakeEvent("ArrowUp", { ctrlKey: true })
    s.controller.onRootKeyDown(open.event)
    expect(open.prevented()).toBe(1)
    expect(open.stopped()).toBe(1)
    expect(s.controller.listed()).toBe(true)

    const closeList = fakeEvent("ArrowDown", { ctrlKey: true })
    s.controller.onRootKeyDown(closeList.event)
    expect(closeList.prevented()).toBe(1)
    expect(closeList.stopped()).toBe(1)
    expect(s.controller.listed()).toBe(false)
    expect(s.calls).toEqual([])

    const closeWindow = fakeEvent("ArrowDown", { ctrlKey: true })
    s.controller.onRootKeyDown(closeWindow.event)
    expect(closeWindow.prevented()).toBe(1)
    expect(s.calls).toEqual(["close"])
  })

  test("root keys ignore plain keys, extra modifiers and composition", () => {
    const s = setup()
    for (const event of [
      fakeEvent("ArrowUp"),
      fakeEvent("ArrowUp", { ctrlKey: true, altKey: true }),
      fakeEvent("ArrowUp", { ctrlKey: true, metaKey: true }),
      fakeEvent("ArrowUp", { ctrlKey: true, isComposing: true }),
    ]) {
      s.controller.onRootKeyDown(event.event)
      expect(event.prevented()).toBe(0)
      expect(event.stopped()).toBe(0)
    }
    expect(s.controller.listed()).toBe(false)
    expect(s.calls).toEqual([])
  })

  test("root Delete keyup releases the warning for the next press", () => {
    const s = setup({}, turns("answer"))
    s.controller.onFieldKeyDown(fakeEvent("Delete", { repeat: false }).event)
    expect(s.controller.armed()).toBe(true)
    const keyUp = fakeEvent("Delete")
    s.controller.onRootKeyUp(keyUp.event)
    s.controller.onFieldKeyDown(fakeEvent("Delete", { repeat: false }).event)
    expect(s.controller.armed()).toBe(false)
    expect(s.calls).toEqual(["clear"])
  })

  test("quick list keys move, wrap, ask, close and ignore modified Enter", () => {
    const s = setup()
    s.controller.openList()
    const down = fakeEvent("ArrowDown")
    s.controller.onListKeyDown(down.event)
    expect(down.prevented()).toBe(1)
    expect(down.immediate()).toBe(1)
    expect(s.controller.chosen()).toBe(1)

    s.controller.onListKeyDown(fakeEvent("ArrowUp").event)
    expect(s.controller.chosen()).toBe(0)
    s.controller.onListKeyDown(fakeEvent("ArrowUp").event)
    expect(s.controller.chosen()).toBe(QUICK_PROMPTS.length - 1)

    const composed = fakeEvent("ArrowDown", { isComposing: true })
    s.controller.onListKeyDown(composed.event)
    expect(composed.prevented()).toBe(0)
    expect(s.controller.chosen()).toBe(QUICK_PROMPTS.length - 1)

    const shifted = fakeEvent("Enter", { shiftKey: true })
    s.controller.onListKeyDown(shifted.event)
    expect(shifted.prevented()).toBe(0)
    expect(s.controller.listed()).toBe(true)

    const enter = fakeEvent("Enter")
    s.controller.onListKeyDown(enter.event)
    expect(enter.prevented()).toBe(1)
    expect(s.controller.listed()).toBe(false)
    expect(s.calls).toEqual([`ask:${QUICK_PROMPTS[QUICK_PROMPTS.length - 1]}`])

    s.controller.openList()
    const escape = fakeEvent("Escape")
    s.controller.onListKeyDown(escape.event)
    expect(escape.prevented()).toBe(1)
    expect(s.controller.listed()).toBe(false)
  })
})

describe("desktop dialog controller clear and labels", () => {
  test("the clear button arms on the first click and clears on the second", () => {
    const s = setup({}, turns("one"))
    s.controller.clearClick()
    expect(s.controller.armed()).toBe(true)
    expect(s.calls).toEqual([])
    s.controller.clearClick()
    expect(s.controller.armed()).toBe(false)
    expect(s.calls).toEqual(["clear"])
  })

  test("copying the whole thread respects the selection guard", () => {
    const s = setup()
    s.controller.copyThread()
    expect(s.calls).toEqual(["copy"])
    s.setSelecting(true)
    s.controller.copyThread()
    expect(s.calls).toEqual(["copy"])
  })

  test("the clear warning disarms on typing and expires after fake time", () => {
    const s = setup({}, turns("one"))
    s.controller.clearClick()
    expect(s.controller.armed()).toBe(true)
    s.field.setValue("typed")
    s.controller.onFieldInput()
    expect(s.controller.armed()).toBe(false)

    s.field.setValue("")
    s.controller.onFieldInput()
    s.controller.clearClick()
    expect(s.controller.armed()).toBe(true)
    s.clear.advance(4000)
    expect(s.controller.armed()).toBe(false)
  })

  test("derived labels follow state, reading view, list and model", () => {
    const s = setup({}, { ...turns("one", "two"), pending: ["queued"] })
    s.controller.scrollToEnd()
    s.queue.runNext()
    expect(s.controller.placeholder()).toBe("ask a side question")
    expect(s.controller.thinkingText()).toBe("thinking...")
    s.setModel("gpt-test")
    expect(s.controller.thinkingText()).toBe("gpt-test is thinking...")
    expect(s.controller.countText()).toBe("2 answered, 1 waiting")
    expect(s.controller.copyText()).toBe("copy thread")
    expect(s.controller.reasoningText()).toBe("reasoning as is")
    expect(s.controller.canClear()).toBe(true)
    expect(s.controller.clearWarning()).toBe("click again to clear 2 questions")
    expect(s.controller.notice()).toBe("")
    expect(s.controller.marker()).toBe("▸ 6 quick prompts")

    s.scroll.setScrollTop(50)
    s.controller.onScroll()
    expect(s.controller.notice()).toBe("↓ 40 below")

    s.controller.openList()
    expect(s.controller.canClear()).toBe(false)
    expect(s.controller.marker()).toBe("▾ 6 quick prompts")

    const single = setup({}, turns("one"))
    expect(single.controller.clearWarning()).toBe("click again to clear 1 question")
  })
})
