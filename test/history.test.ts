import { describe, expect, test } from "bun:test"
import { HISTORY_LIMIT, NOT_BROWSING, draftOnClose, recalled, remembered } from "../src/history.ts"

describe("remembered", () => {
  test("a question is kept as the one to recall first", () => {
    expect(remembered([], "why did the second test fail")).toEqual(["why did the second test fail"])
  })

  test("a question asked twice in a row is kept once", () => {
    expect(remembered(["one"], "one")).toEqual(["one"])
  })

  test("the same question asked again later is kept again", () => {
    expect(remembered(["one", "two"], "one")).toEqual(["one", "two", "one"])
  })

  test("a question with nothing in it is not kept", () => {
    expect(remembered(["one"], "   ")).toEqual(["one"])
    expect(remembered([], "")).toEqual([])
  })

  test("a question is kept trimmed, so the recall types nothing extra", () => {
    expect(remembered([], "  why  ")).toEqual(["why"])
  })

  test("the oldest question goes once the list holds 100 questions", () => {
    const full = Array.from({ length: 100 }, (_, index) => `q${index}`)
    const after = remembered(full, "newest")

    expect(after).toHaveLength(100)
    expect(after[0]).toBe("q1")
    expect(after.at(-1)).toBe("newest")
  })

  test("literal questions keep the 100-question cap after several additions", () => {
    const full = Array.from({ length: 100 }, (_, index) => `q${index}`)
    const at99 = remembered(full.slice(0, 99), "q99")
    const trimmedOnce = remembered(at99, "q100")
    const trimmedThrice = remembered(remembered(trimmedOnce, "q101"), "q102")

    expect(at99).toEqual(full)
    expect(trimmedOnce).toHaveLength(100)
    expect(trimmedOnce[0]).toBe("q1")
    expect(trimmedThrice).toHaveLength(100)
    expect(trimmedThrice[0]).toBe("q3")
    expect(trimmedThrice.at(-1)).toBe("q102")
  })

  test("the list it is given is left alone", () => {
    const before = ["one"]
    const after = remembered(before, "two")

    expect(before).toEqual(["one"])
    expect(after).not.toBe(before)
  })
})

describe("draftOnClose", () => {
  test("what was typed with nothing recalled is the draft", () => {
    expect(draftOnClose(NOT_BROWSING, "half a thought")).toBe("half a thought")
  })

  test("a recalled question left untouched is not the draft", () => {
    expect(draftOnClose({ index: 2, draft: "", recalledText: "third" }, "third")).toBe("")
    expect(
      draftOnClose({ index: 1, draft: "half a thought", recalledText: "second" }, "second"),
    ).toBe("half a thought")
  })

  test("a recalled question edited in the field is the draft", () => {
    expect(
      draftOnClose({ index: 2, draft: "", recalledText: "third" }, "third, but narrower"),
    ).toBe("third, but narrower")
  })

  test("a recalled question cleared in the field leaves no draft behind", () => {
    expect(draftOnClose({ index: 2, draft: "half a thought", recalledText: "third" }, "")).toBe("")
  })

  test("a full history trimmed after recall keeps the original draft", () => {
    const full = Array.from({ length: HISTORY_LIMIT }, (_, index) => `q${index}`)
    const move = recalled(full, NOT_BROWSING, -1, "half a thought", 0)!
    const after = remembered(full, "a quick prompt")

    expect(after[move.browse.index!]).not.toBe(move.text)
    expect(draftOnClose(move.browse, move.text)).toBe("half a thought")
  })
})

describe("recalled", () => {
  const asked = ["first", "second", "third"]

  test("up on an empty composer brings the newest question", () => {
    const move = recalled(asked, NOT_BROWSING, -1, "", 0)

    expect(move).toEqual({
      browse: { index: 2, draft: "", recalledText: "third" },
      text: "third",
      cursor: 0,
    })
  })

  test("up again walks back to the one before", () => {
    const move = recalled(
      asked,
      { index: 2, draft: "", recalledText: "third" },
      -1,
      "third",
      0,
    )

    expect(move?.text).toBe("second")
    expect(move?.browse.index).toBe(1)
    expect(move?.browse.recalledText).toBe("second")
  })

  test("up at the oldest question stays there", () => {
    expect(
      recalled(asked, { index: 0, draft: "", recalledText: "first" }, -1, "first", 0),
    ).toBeUndefined()
  })

  test("down walks forward again and lands at the end of the question", () => {
    const move = recalled(
      asked,
      { index: 1, draft: "", recalledText: "second" },
      1,
      "second",
      6,
    )

    expect(move?.text).toBe("third")
    expect(move?.browse.index).toBe(2)
    expect(move?.browse.recalledText).toBe("third")
    expect(move?.cursor).toBe("third".length)
  })

  test("down past the newest leaves the composer as empty as it was entered", () => {
    const move = recalled(
      asked,
      { index: 2, draft: "", recalledText: "third" },
      1,
      "third",
      5,
    )

    expect(move).toEqual({
      browse: { index: null, draft: "", recalledText: "" },
      text: "",
      cursor: 0,
    })
  })

  test("down does nothing while nothing has been recalled", () => {
    expect(recalled(asked, NOT_BROWSING, 1, "", 0)).toBeUndefined()
  })

  test("a draft of its own keeps up with the composer away from its start", () => {
    expect(recalled(asked, NOT_BROWSING, -1, "why", 3)).toBeUndefined()
    expect(recalled(asked, NOT_BROWSING, -1, "why", 1)).toBeUndefined()
  })

  test("up from the start of a draft recalls and keeps the draft", () => {
    const move = recalled(asked, NOT_BROWSING, -1, "why", 0)

    expect(move?.text).toBe("third")
    expect(move?.browse).toEqual({ index: 2, draft: "why", recalledText: "third" })
  })

  test("the empty composer is read as the start wherever the cursor is reported", () => {
    expect(recalled(asked, NOT_BROWSING, -1, "", 0)?.text).toBe("third")
    expect(recalled(asked, NOT_BROWSING, -1, "", 1)?.text).toBe("third")
  })

  test("a recalled question takes up and down at its own ends only", () => {
    expect(
      recalled(asked, { index: 2, draft: "", recalledText: "third" }, -1, "third", 2),
    ).toBeUndefined()
    expect(
      recalled(asked, { index: 2, draft: "", recalledText: "third" }, -1, "third", 0)?.text,
    ).toBe("second")
    expect(
      recalled(asked, { index: 0, draft: "", recalledText: "first" }, 1, "first", 5)?.text,
    ).toBe("second")
  })

  test("a cursor past the end of the text still counts as the end", () => {
    expect(
      recalled(asked, { index: 0, draft: "", recalledText: "first" }, 1, "first", 99)?.text,
    ).toBe("second")
  })

  test("no question asked yet leaves the keys to the composer", () => {
    expect(recalled([], NOT_BROWSING, -1, "", 0)).toBeUndefined()
    expect(recalled([], NOT_BROWSING, 1, "", 0)).toBeUndefined()
  })

  test("the walk back down puts the draft back at its end", () => {
    const up = recalled(asked, NOT_BROWSING, -1, "half a thought", 0)
    const down = recalled(asked, up!.browse, 1, up!.text, up!.text.length)

    expect(down?.text).toBe("half a thought")
    expect(down?.cursor).toBe("half a thought".length)
    expect(down?.browse.index).toBeNull()
  })

  test("the list and the position it is given are left alone", () => {
    const items = ["one", "two"]
    const browse = { index: 1, draft: "typed", recalledText: "two" }
    const move = recalled(items, browse, -1, "two", 0)

    expect(items).toEqual(["one", "two"])
    expect(browse).toEqual({ index: 1, draft: "typed", recalledText: "two" })
    expect(move?.browse).not.toBe(browse)
  })

  test("after one trim up walks to the question before the recalled one", () => {
    const full = Array.from({ length: 100 }, (_, index) => `q${index}`)
    const newest = recalled(full, NOT_BROWSING, -1, "", 0)!
    const afterTrim = remembered(full, "a quick prompt")

    const move = recalled(afterTrim, newest.browse, -1, newest.text, 0)

    expect(move?.text).toBe("q98")
    expect(move?.browse.index).toBe(97)
    expect(move?.browse.recalledText).toBe("q98")
  })

  test("after one trim down walks to the next real question", () => {
    const full = Array.from({ length: 100 }, (_, index) => `q${index}`)
    const browse = { index: 50, draft: "draft", recalledText: "q50" }
    const afterTrim = remembered(full, "a quick prompt")

    const move = recalled(afterTrim, browse, 1, "q50", 3)

    expect(move?.text).toBe("q51")
    expect(move?.browse.index).toBe(50)
    expect(move?.browse.recalledText).toBe("q51")
    expect(move?.cursor).toBe("q51".length)
  })

  test("after one trim down past the newest question restores the draft", () => {
    const full = Array.from({ length: 100 }, (_, index) => `q${index}`)
    const newest = recalled(full, NOT_BROWSING, -1, "half a thought", 0)!
    const afterTrim = remembered(full, "a quick prompt")
    const next = recalled(afterTrim, newest.browse, 1, newest.text, newest.text.length)!
    const draft = recalled(afterTrim, next.browse, 1, next.text, next.text.length)

    expect(next.text).toBe("a quick prompt")
    expect(next.browse.index).toBe(99)
    expect(draft).toEqual({
      browse: { index: null, draft: "half a thought", recalledText: "" },
      text: "half a thought",
      cursor: "half a thought".length,
    })
  })

  test("after several trims up and down still walk the questions around the recalled one", () => {
    const full = Array.from({ length: 100 }, (_, index) => `q${index}`)
    const browse = { index: 50, draft: "draft", recalledText: "q50" }
    let trimmed: readonly string[] = full
    for (const question of ["n1", "n2", "n3"]) trimmed = remembered(trimmed, question)

    const up = recalled(trimmed, browse, -1, "q50", 0)
    const down = recalled(trimmed, browse, 1, "q50", 3)

    expect(up?.text).toBe("q49")
    expect(up?.browse.index).toBe(46)
    expect(down?.text).toBe("q51")
    expect(down?.browse.index).toBe(48)
  })

  test("duplicate question text continues from the occurrence nearest the recalled position", () => {
    const items = ["x", "dup", "y", "dup", "z"]
    const browse = { index: 4, draft: "", recalledText: "dup" }

    const up = recalled(items, browse, -1, "dup", 0)
    const down = recalled(items, browse, 1, "dup", 3)

    expect(up?.text).toBe("y")
    expect(up?.browse.index).toBe(2)
    expect(down?.text).toBe("z")
    expect(down?.browse.index).toBe(4)
  })

  test("duplicate question text at the stored position stays there", () => {
    const items = ["dup", "a", "dup", "b", "dup"]
    const browse = { index: 2, draft: "", recalledText: "dup" }

    expect(recalled(items, browse, -1, "dup", 0)?.text).toBe("a")
    expect(recalled(items, browse, 1, "dup", 3)?.text).toBe("b")
  })

  test("a recalled question missing from the history yields no step", () => {
    const browse = { index: 1, draft: "draft", recalledText: "gone" }

    expect(recalled(["one", "two", "three"], browse, -1, "gone", 0)).toBeUndefined()
    expect(recalled(["one", "two", "three"], browse, 1, "gone", "gone".length)).toBeUndefined()
  })
})
