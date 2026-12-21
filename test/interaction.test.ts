import { describe, expect, test } from "bun:test"
import {
  bindings,
  canClearThread,
  footerMode,
  hintWidth,
  hints,
  opensFromSession,
  retryQuestion,
  SESSION_OPEN_BIND,
  THREAD_COPY_BIND,
  type InteractionMode,
} from "../src/interaction.ts"
import {
  belowLabel,
  clearLabel,
  copyLabel,
  countLabel,
  footerRow,
  FOOTER_GAP,
  FOOTER_PAD,
  type FooterRow,
} from "../src/footer.ts"

const mode = (over: Partial<InteractionMode> = {}): InteractionMode => ({
  waiting: false,
  typed: false,
  listed: false,
  hasTurns: true,
  canRetry: false,
  canJump: true,
  ...over,
})

const enabledIntents = (m: InteractionMode) =>
  new Set(bindings(() => m).filter((binding) => binding.enabled()).map((binding) => binding.intent))

describe("the key table", () => {
  test("one table builds every bind of the dialog keymap", () => {
    expect(bindings(() => mode()).map((binding) => [binding.bind, binding.intent])).toEqual([
      ["pageup", "page_up"],
      ["pagedown", "page_down"],
      ["ctrl+home", "home"],
      ["ctrl+end", "end"],
      ["ctrl+up", "list"],
      ["ctrl+down", "step_down"],
      ["delete", "clear"],
      ["enter", "retry"],
      ["ctrl+shift+c", "copy_thread"],
      ["up", "recall_older"],
      ["down", "recall_newer"],
      ["up", "choose_up"],
      ["down", "choose_down"],
      ["enter", "choose"],
      ["escape", "close_list"],
    ])
  })

  test("the enabled predicate of each command comes from the mode", () => {
    const open = enabledIntents(mode())
    for (const intent of [
      "page_up",
      "page_down",
      "home",
      "end",
      "list",
      "step_down",
      "clear",
      "copy_thread",
      "recall_older",
      "recall_newer",
    ]) {
      expect(open.has(intent as never)).toBe(true)
    }
    for (const intent of ["choose_up", "choose_down", "choose", "close_list"]) {
      expect(open.has(intent as never)).toBe(false)
    }

    const listed = enabledIntents(mode({ listed: true }))
    expect(listed.has("clear")).toBe(false)
    expect(listed.has("recall_older")).toBe(false)
    expect(listed.has("recall_newer")).toBe(false)
    expect(listed.has("choose_up")).toBe(true)
    expect(listed.has("choose_down")).toBe(true)
    expect(listed.has("choose")).toBe(true)
    expect(listed.has("close_list")).toBe(true)
  })

  test("Delete is enabled only for an idle, empty, unlisted composer", () => {
    const clear = (m: InteractionMode) =>
      bindings(() => m).find((binding) => binding.bind === "delete")
    expect(clear(mode())?.enabled()).toBe(true)
    expect(clear(mode({ waiting: true }))?.enabled()).toBe(false)
    expect(clear(mode({ typed: true }))?.enabled()).toBe(false)
    expect(clear(mode({ listed: true }))?.enabled()).toBe(false)
    expect(clear(mode({ hasTurns: false }))?.enabled()).toBe(false)
  })

  test("the clear bind and hint share one clear predicate", () => {
    const clear = (m: InteractionMode) =>
      bindings(() => m).find((binding) => binding.bind === "delete")
    for (const m of [
      mode(),
      mode({ hasTurns: false }),
      mode({ waiting: true }),
      mode({ typed: true }),
      mode({ listed: true }),
    ]) {
      expect(clear(m)?.enabled()).toBe(canClearThread(m))
      expect(hints(m, 200).some(([key]) => key === "delete")).toBe(canClearThread(m))
    }
  })

  test("Enter retries only an idle failed thread with an empty composer", () => {
    const retry = (m: InteractionMode) =>
      bindings(() => m).find((binding) => binding.intent === "retry")
    expect(retry(mode({ canRetry: true }))?.enabled()).toBe(true)
    expect(retry(mode())?.enabled()).toBe(false)
    expect(retry(mode({ canRetry: true, waiting: true }))?.enabled()).toBe(false)
    expect(retry(mode({ canRetry: true, typed: true }))?.enabled()).toBe(false)
    expect(retry(mode({ canRetry: true, listed: true }))?.enabled()).toBe(false)
  })

  test("the retry question label is available only for a paused failure and an empty composer", () => {
    expect(retryQuestion(mode({ canRetry: true }))).toBe(true)
    expect(retryQuestion(mode())).toBe(false)
    expect(retryQuestion(mode({ canRetry: true, typed: true }))).toBe(false)
  })

  test("whole-thread copy has a keyboard bind and a palette action when a thread exists", () => {
    expect(THREAD_COPY_BIND).toBe("ctrl+shift+c")
    const copy = bindings(() => mode()).find((binding) => binding.intent === "copy_thread")
    expect(copy).toMatchObject({
      id: "session.aside.copy",
      bind: THREAD_COPY_BIND,
      title: "Copy the whole side thread",
      palette: true,
    })
    expect(copy?.enabled()).toBe(true)
    expect(
      bindings(() => mode({ hasTurns: false })).find((binding) => binding.intent === "copy_thread")
        ?.enabled(),
    ).toBe(false)
  })

  test("the list effect follows the list state", () => {
    const effect = (intent: "list" | "step_down", m: InteractionMode) =>
      bindings(() => m).find((binding) => binding.intent === intent)?.effect()
    expect(effect("list", mode())).toBe("open")
    expect(effect("list", mode({ listed: true }))).toBe("close")
    expect(effect("step_down", mode())).toBe("close-window")
    expect(effect("step_down", mode({ listed: true }))).toBe("close")
  })
})

describe("opensFromSession", () => {
  test("the session command and the window list read one bind", () => {
    expect(SESSION_OPEN_BIND).toBe("ctrl+up")
    expect(bindings(() => mode()).find((binding) => binding.id === "session.aside.list")?.bind).toBe(
      SESSION_OPEN_BIND,
    )
  })

  test("an open session with no window opens one", () => {
    expect(opensFromSession("ses_1", undefined)).toBe(true)
  })

  test("a window already up keeps the key to itself", () => {
    expect(opensFromSession("ses_1", "ses_1")).toBe(false)
    expect(opensFromSession("ses_1", "ses_2")).toBe(false)
  })

  test("no open session takes the key nowhere", () => {
    expect(opensFromSession(undefined, undefined)).toBe(false)
  })
})

const IDLE = mode()
const IDLE_TYPED = mode({ typed: true })
const WAITING = mode({ waiting: true })
const WAITING_TYPED = mode({ waiting: true, typed: true })
const MODES = [IDLE, IDLE_TYPED, WAITING, WAITING_TYPED]

const PANEL_WIDTH = 88

type HintOver = { panelWidth?: number; copy?: string; right?: string }

const hintsFor = (m: InteractionMode, over: HintOver = {}) =>
  footerRow(m, over.panelWidth ?? PANEL_WIDTH, over.copy ?? "copy thread", over.right ?? "").hints

const keyNames = (m: InteractionMode, over: HintOver = {}) =>
  hintsFor(m, over).map(([key]) => key)

describe("footerMode", () => {
  test("the row reads two facts: a question is out, and the composer holds text", () => {
    expect(footerMode(IDLE)).toBe("idle")
    expect(footerMode(IDLE_TYPED)).toBe("idle-typed")
    expect(footerMode(WAITING)).toBe("waiting")
    expect(footerMode(WAITING_TYPED)).toBe("waiting-typed")
  })
})

describe("the hint table", () => {
  test("a hint's key is the bind of the same table entry", () => {
    const bound = bindings(() => mode()).map((binding) => binding.bind)
    for (const m of MODES) {
      for (const [key] of hints(m, 200)) {
        for (const part of key.split("/")) {
          expect(bound.some((bind) => bind === part || bind.endsWith(part))).toBe(true)
        }
      }
    }
  })

  test("every key the row names is a bind the window takes", () => {
    const bound = new Set(["ctrl+up/down", "ctrl+home/end", "delete", "ctrl+shift+c", "enter"])
    for (const m of MODES) {
      for (const [key] of hintsFor(m, { panelWidth: 200 })) expect(bound.has(key)).toBe(true)
    }
  })

  test("the hints a panel gets fit the room the row has left", () => {
    for (const m of MODES) {
      for (const panelWidth of [20, 40, 51, 60, 88, 140]) {
        for (const right of ["", "↓ 4 below", "↓ 2 new answers, click to read"]) {
          for (const copy of ["copy thread", "nothing to copy"]) {
            const room = Math.max(
              0,
              panelWidth -
                (2 * FOOTER_PAD + copy.length + right.length + FOOTER_GAP * (right ? 3 : 2)),
            )
            const used = hints(m, room).reduce((sum, [key, rest]) => sum + key.length + rest.length, 0)
            expect(used).toBeLessThanOrEqual(room)
          }
        }
      }
    }
  })

  test("the whole footer row fits its panel at every supported width", () => {
    for (const panelWidth of [20, 30, 44, 60, 88]) {
      for (const m of MODES) {
        for (const copy of ["copy thread", "nothing to copy"]) {
          for (const [right, compact] of [
            ["", ""],
            [belowLabel(1, 0), belowLabel(1, 0, true)],
            [belowLabel(2, 0), belowLabel(2, 0, true)],
            [belowLabel(0, 4), belowLabel(0, 4, true)],
            [belowLabel(0, 100), belowLabel(0, 100, true)],
          ] as const) {
            const row = footerRow(m, panelWidth, copy, right, compact)
            const hintWidth = row.hints.reduce((sum, [key, rest]) => sum + key.length + rest.length, 0)
            const parts = (row.copy ? 1 : 0) + (row.right ? 1 : 0) + (row.hints.length ? 1 : 0)
            const composed =
              2 * FOOTER_PAD +
              row.copy.length +
              row.right.length +
              hintWidth +
              FOOTER_GAP * parts
            expect(composed).toBeLessThanOrEqual(panelWidth)
            expect([right, compact]).toContain(row.right)
          }
        }
      }
    }
  })

  test("the whole row keeps wide wording, compacts the notice, then drops the copy label", () => {
    const full = belowLabel(2, 0)
    const compact = belowLabel(2, 0, true)
    expect(compact).toBe("↓ 2 new")

    const wide = footerRow(IDLE, 88, "copy thread", full, compact)
    expect(wide.right).toBe(full)
    expect(wide.copy).toBe("copy thread")

    const roomy = footerRow(IDLE, 60, "copy thread", full, compact)
    expect(roomy).toEqual({ copy: "copy thread", hints: [], right: full })

    for (const panelWidth of [44, 30]) {
      const row = footerRow(IDLE, panelWidth, "copy thread", full, compact)
      expect(row).toEqual({ copy: "copy thread", hints: [], right: compact })
    }

    expect(footerRow(IDLE, 20, "copy thread", full, compact)).toEqual({
      copy: "",
      hints: [],
      right: compact,
    })
  })

  test("omitted labels reserve neither text nor gap width", () => {
    const row = footerRow(IDLE, 20, "nothing to copy", "↓ 100 below", "↓ 100 below")
    expect(row).toEqual({ copy: "", hints: [], right: "↓ 100 below" })
    const composed = 2 * FOOTER_PAD + row.right.length + FOOTER_GAP
    expect(composed).toBe(18)
    expect(composed).toBeLessThanOrEqual(20)

    expect(footerRow(IDLE, 20, "nothing to copy", "", "")).toEqual({
      copy: "",
      hints: [],
      right: "",
    })
    expect(footerRow(IDLE, 30, "nothing to copy", "", "")).toEqual({
      copy: "nothing to copy",
      hints: [],
      right: "",
    })
  })

  test("full wording and hint tiers stay unchanged on wide panels", () => {
    const row: FooterRow = footerRow(IDLE, 88, "copy thread", "", "")
    expect(row.copy).toBe("copy thread")
    expect(row.hints.map(([key]) => key)).toEqual([
      "ctrl+up/down",
      "ctrl+home/end",
      "delete",
    ])
  })

  test("while the quick list owns Enter the queue hint is hidden and returns when it closes", () => {
    const waitingTyped = mode({ waiting: true, typed: true })
    const listed = mode({ waiting: true, typed: true, listed: true })
    expect(keyNames(waitingTyped, { panelWidth: 200 })).toEqual([
      "enter",
      "ctrl+home/end",
      "ctrl+shift+c",
    ])
    expect(hintsFor(waitingTyped, { panelWidth: 200 }).find(([key]) => key === "enter")).toEqual([
      "enter",
      " queues · ",
    ])
    expect(keyNames(listed, { panelWidth: 200 })).toEqual(["ctrl+home/end", "ctrl+shift+c"])
    expect(hintsFor(listed, { panelWidth: 200 }).some(([key]) => key === "enter")).toBe(false)
    const closed = mode({ waiting: true, typed: true, listed: false })
    expect(keyNames(closed, { panelWidth: 200 })).toEqual([
      "enter",
      "ctrl+home/end",
      "ctrl+shift+c",
    ])
    expect(bindings(() => listed).find((binding) => binding.intent === "choose")?.enabled()).toBe(
      true,
    )
  })

  test("a panel too narrow for a hint draws none", () => {
    expect(keyNames(IDLE, { panelWidth: 20, copy: "nothing to copy" })).toEqual([])
    expect(keyNames(IDLE, { panelWidth: 0 })).toEqual([])
  })

  test("the shared hint width sums key and rest lengths of a tier", () => {
    expect(hintWidth([])).toBe(0)
    expect(hintWidth([["delete", " clear thread"]])).toBe(19)
    expect(
      hintWidth([
        ["ctrl+home/end", " jump · "],
        ["delete", " clear thread"],
      ]),
    ).toBe(13 + 8 + 6 + 13)
  })

  test("the shared hint width matches the separated tier the table picks", () => {
    expect(hintWidth(hints(IDLE, 200))).toBe(90)
    expect(hintWidth(hints(IDLE, 63))).toBe(12 + 11 + 13 + 8 + 6 + 13)
  })

  test("the footer row fit decision agrees with the shared hint width at the boundary", () => {
    const copy = "copy thread"
    const labels = 2 * FOOTER_PAD + copy.length + FOOTER_GAP
    const wide = hints(IDLE, 200)
    const exact = labels + FOOTER_GAP + hintWidth(wide)
    expect(footerRow(IDLE, exact, copy, "").hints).toEqual(wide)
    expect(hintWidth(footerRow(IDLE, exact - 1, copy, "").hints)).toBeLessThan(hintWidth(wide))
    const narrow = footerRow(IDLE, exact - 1, copy, "").hints
    expect(hintWidth(narrow)).toBe(12 + 11 + 13 + 8 + 6 + 13)
    const narrowExact = labels + FOOTER_GAP + hintWidth(narrow)
    expect(footerRow(IDLE, narrowExact, copy, "").hints).toEqual(narrow)
    expect(hintWidth(footerRow(IDLE, narrowExact - 1, copy, "").hints)).toBeLessThan(
      hintWidth(narrow),
    )
  })

  test("the tiers drop from the tail: clear, then jump, then list", () => {
    expect(hints(IDLE, 63).map(([key]) => key)).toEqual(["ctrl+up/down", "ctrl+home/end", "delete"])
    expect(hints(IDLE, 50).map(([key]) => key)).toEqual(["ctrl+up/down", "ctrl+home/end"])
    expect(hints(IDLE, 25).map(([key]) => key)).toEqual(["ctrl+up/down"])
    expect(hints(IDLE, 18).map(([key]) => key)).toEqual(["ctrl+home/end"])
    expect(hints(IDLE, 10)).toEqual([])
  })

  test("whole-thread copy is named only when a wider tier has room", () => {
    expect(hints(IDLE, 63).some(([key]) => key === THREAD_COPY_BIND)).toBe(false)
    expect(hints(IDLE, 200).map(([key]) => key)).toEqual([
      "ctrl+up/down",
      "ctrl+home/end",
      "delete",
      THREAD_COPY_BIND,
    ])
    expect(hints(IDLE_TYPED, 200).map(([key]) => key)).toEqual(["ctrl+home/end", THREAD_COPY_BIND])
    expect(hints(mode({ hasTurns: false }), 200).some(([key]) => key === THREAD_COPY_BIND)).toBe(false)
  })
})

describe("the hints of a mode", () => {
  test("a reading window names the list, the jump and the clear", () => {
    expect(keyNames(IDLE)).toEqual(["ctrl+up/down", "ctrl+home/end", "delete"])
  })

  test("a failed thread names the retry before the other idle hints", () => {
    expect(hints(mode({ canRetry: true }), 200).map(([key]) => key)).toEqual([
      "enter",
      "ctrl+up/down",
      "ctrl+home/end",
      "delete",
      THREAD_COPY_BIND,
    ])
    expect(keyNames(mode({ canRetry: true, typed: true }))).not.toContain("enter")
    expect(keyNames(mode({ canRetry: true, listed: true }))).not.toContain("enter")
  })

  test("a thread with nothing in it drops the clear", () => {
    expect(keyNames(mode({ hasTurns: false }))).toEqual(["ctrl+up/down", "ctrl+home/end"])
  })

  test("a transcript that fits drops the jump, because there is nowhere to jump", () => {
    expect(keyNames(mode({ canJump: false }))).toEqual(["ctrl+up/down", "delete"])
    expect(keyNames(mode({ typed: true, canJump: false }))).toEqual(["ctrl+shift+c"])
  })

  test("a typed question names the jump and the keyboard copy", () => {
    expect(keyNames(IDLE_TYPED)).toEqual(["ctrl+home/end", "ctrl+shift+c"])
  })

  test("a waiting window with an empty composer names the list and the jump", () => {
    expect(keyNames(WAITING)).toEqual(["ctrl+up/down", "ctrl+home/end"])
  })

  test("a waiting window with a question typed names the queue", () => {
    expect(keyNames(WAITING_TYPED)).toEqual(["enter", "ctrl+home/end", "ctrl+shift+c"])
  })

  test("no row names a key the reader already knows", () => {
    for (const m of MODES) {
      for (const [key, rest] of hintsFor(m, { panelWidth: 200 })) {
        expect(key).not.toBe("page up/down")
        expect(key).not.toBe("wheel")
        expect(key).not.toContain("esc")
        expect(rest).not.toContain("scroll")
      }
    }
  })

  test("the prompt list is named only over an empty composer", () => {
    expect(keyNames(IDLE)).toContain("ctrl+up/down")
    expect(keyNames(WAITING)).toContain("ctrl+up/down")
    expect(keyNames(IDLE_TYPED)).not.toContain("ctrl+up/down")
    expect(keyNames(WAITING_TYPED)).not.toContain("ctrl+up/down")
  })

  test("the clear is named only over an idle thread with a turn in it", () => {
    expect(keyNames(IDLE)).toContain("delete")
    expect(keyNames(mode({ hasTurns: false }))).not.toContain("delete")
    expect(keyNames(mode({ listed: true }))).not.toContain("delete")
  })

  test("the jump is named whenever the transcript runs past the window", () => {
    for (const m of MODES) expect(keyNames({ ...m, canJump: true })).toContain("ctrl+home/end")
  })

  test("a narrow reading window keeps the list, because that is what an empty composer is for", () => {
    expect(keyNames(IDLE, { panelWidth: 48, copy: "nothing to copy" })).toEqual(["ctrl+up/down"])
  })
})

describe("the footer labels", () => {
  test("a session with nothing asked and nothing queued says nothing", () => {
    expect(countLabel(0, 0)).toBe("")
  })

  test("a queue with no answer yet says how many wait", () => {
    expect(countLabel(0, 2)).toBe("2 waiting")
  })

  test("answers alone say how many", () => {
    expect(countLabel(3, 0)).toBe("3 answered")
  })

  test("answers and a queue are named together", () => {
    expect(countLabel(3, 2)).toBe("3 answered, 2 waiting")
  })

  test("an empty thread has nothing to copy", () => {
    expect(copyLabel(0)).toBe("nothing to copy")
  })

  test("a thread with a turn offers the copy", () => {
    expect(copyLabel(1)).toBe("copy thread")
  })

  test("nothing new and nothing below says nothing", () => {
    expect(belowLabel(0, 0)).toBe("")
  })

  test("one new answer offers the way down", () => {
    expect(belowLabel(1, 4)).toBe("↓ 1 new answer, click to read")
  })

  test("several new answers are plural", () => {
    expect(belowLabel(3, 4)).toBe("↓ 3 new answers, click to read")
  })

  test("rows below with nothing new count rows", () => {
    expect(belowLabel(0, 4)).toBe("↓ 4 below")
  })

  test("the compact notice keeps the count and stays actionable", () => {
    expect(belowLabel(1, 4, true)).toBe("↓ 1 new")
    expect(belowLabel(3, 4, true)).toBe("↓ 3 new")
    expect(belowLabel(0, 4, true)).toBe("↓ 4 below")
    expect(belowLabel(0, 0, true)).toBe("")
  })

  test("a large count keeps a compact notice that fits a twenty-cell row", () => {
    expect(belowLabel(0, 99999, true)).toBe("↓ 99999 below")
    expect(belowLabel(0, 100000, true)).toBe("↓ 100000")
    expect(belowLabel(100000, 0, true)).toBe("↓ 100000 new")
    expect(belowLabel(1000000, 0, true)).toBe("↓ 1000000 new")
    expect(belowLabel(10000000, 0, true)).toBe("↓ 10000000")
    for (const right of [
      belowLabel(0, 100000),
      belowLabel(0, 1000000),
      belowLabel(100000, 0),
      belowLabel(10000000, 0),
    ]) {
      const count = Number(right.match(/\d+/)?.[0])
      const compact = right.includes("new")
        ? belowLabel(count, 0, true)
        : belowLabel(0, count, true)
      const row = footerRow(IDLE, 20, "copy thread", right, compact)
      expect(row.right).not.toBe("")
      expect(row.copy).toBe("")
      const composed =
        2 * FOOTER_PAD +
        row.copy.length +
        row.right.length +
        row.hints.reduce((sum, [key, rest]) => sum + key.length + rest.length, 0) +
        FOOTER_GAP * ((row.copy ? 1 : 0) + (row.right ? 1 : 0) + (row.hints.length ? 1 : 0))
      expect(composed).toBeLessThanOrEqual(20)
    }
  })

  test("a notice too wide even when compact is dropped rather than clipped", () => {
    const right = belowLabel(0, 1000000000000000)
    const row = footerRow(IDLE, 20, "copy thread", right, belowLabel(0, 1000000000000000, true))
    expect(row).toEqual({ copy: "", hints: [], right: "" })
  })

  test("a wide panel names the count and the escape", () => {
    expect(clearLabel(1, PANEL_WIDTH)).toBe("delete again to clear 1 question · esc keeps them")
  })

  test("more than one question is plural", () => {
    expect(clearLabel(2, PANEL_WIDTH)).toBe("delete again to clear 2 questions · esc keeps them")
  })

  test("a narrow panel drops the reassurance rather than cut it", () => {
    expect(clearLabel(2, 44)).toBe("delete again to clear 2")
    expect(clearLabel(2, 30)).toBe("delete again to clear 2")
  })

  test("each clear warning wording fits a 20-cell panel down to the minimal whole warning", () => {
    expect(clearLabel(2, 20)).toBe("delete again")
    expect(clearLabel(1, 20)).toBe("delete again")
    const long = clearLabel(2, 88)
    const short = clearLabel(2, 44)
    const minimal = clearLabel(2, 20)
    expect(long).not.toBe(short)
    expect(short).not.toBe(minimal)
    for (const [panelWidth, expected] of [
      [20, minimal],
      [30, short],
      [44, short],
      [60, long],
      [88, long],
    ] as const) {
      const row = clearLabel(2, panelWidth)
      expect(row).toBe(expected)
      expect(row.length + 2 * FOOTER_PAD).toBeLessThanOrEqual(panelWidth)
    }
  })
})
