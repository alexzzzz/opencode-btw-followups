import { describe, expect, test } from "bun:test"
import { createReading, followDecision, sameReading, sameReadingView } from "../src/reading.ts"
import type { Scrollbox } from "../src/reading.ts"
import type { Reading } from "../src/state.ts"

type Probe = {
  readonly box: Scrollbox
  readonly scrolled: number[]
}

const probe = (start: Partial<Scrollbox> = {}): Probe => {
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

const atBottom = () => probe({ scrollTop: 90 })

type DesktopOptions = {
  readonly height?: number
  readonly scrollHeight?: number
  readonly scrollTop?: number
  readonly questionTop?: number
}

const desktop = (options: DesktopOptions = {}) => {
  let top = options.scrollTop ?? 0
  let scrollHeight = options.scrollHeight ?? 100
  let questionTop = options.questionTop ?? 90
  const height = options.height ?? 10
  const scrolled: number[] = []
  const box: Scrollbox = {
    get scrollTop() {
      return top
    },
    set scrollTop(value: number) {
      top = value
    },
    get height() {
      return height
    },
    get scrollHeight() {
      return scrollHeight
    },
    get screenY() {
      return questionTop - top
    },
    viewport: { screenY: 0 },
    stickyScroll: true,
    scrollTo(target: number) {
      const max = Math.max(0, scrollHeight - height)
      const next = Math.max(0, Math.min(max, Math.round(target)))
      if (next === top) return
      scrolled.push(next)
      top = next
    },
  }
  const atEnd = () => top + height >= scrollHeight - 2
  const frame = (
    reading: ReturnType<typeof createReading>,
    count: number,
    following: boolean,
    lastHeight: number,
    playing: string | undefined,
    held: boolean,
  ) => {
    const view = reading.view()
    if (
      followDecision({
        following,
        grew: scrollHeight > lastHeight,
        hold: playing !== undefined && view.hold,
        restore: view.place !== undefined,
      })
    ) {
      box.scrollTo(scrollHeight)
    }
    reading.onFrame(box, count, playing, held)
    return { following: atEnd(), height: scrollHeight }
  }
  return {
    box,
    scrolled,
    frame,
    grow(value: number) {
      scrollHeight = value
    },
    scrollTo(value: number) {
      top = value
    },
    setQuestionTop(value: number) {
      questionTop = value
    },
    atEnd,
  }
}

describe("holding the newest question", () => {
  test("a reader at the bottom stops following when the question reaches the top", () => {
    const { box, scrolled } = atBottom()
    const reading = createReading(undefined, 1)
    reading.entered(box)
    reading.onFrame(box, 1, "answer", true)
    expect(scrolled).toEqual([90])
    expect(box.stickyScroll).toBe(false)
    expect(reading.view().hold).toBe(true)

    box.scrollHeight = 140
    reading.onFrame(box, 1, "answer", true)
    expect(scrolled).toEqual([90, 130])
  })

  test("a reader parked above is not moved", () => {
    const { box, scrolled } = probe({ scrollTop: 0 })
    const reading = createReading(undefined, 1)
    reading.entered(box)
    reading.onFrame(box, 1, "answer", true)
    expect(scrolled).toEqual([])
    expect(box.stickyScroll).toBe(true)
    expect(reading.view().hold).toBe(false)
  })

  test("no anchor leaves the transcript following its sticky bottom", () => {
    const { box, scrolled } = atBottom()
    const reading = createReading(undefined, 1)
    reading.entered(box)
    reading.onFrame(box, 1, "answer", false)
    expect(scrolled).toEqual([])
    expect(box.stickyScroll).toBe(true)
  })

  test("a hand scroll cancels the hold for the rest of that answer", () => {
    const { box, scrolled } = atBottom()
    const reading = createReading(undefined, 1)
    reading.entered(box)
    reading.onFrame(box, 1, "answer", true)
    expect(scrolled).toEqual([90])

    reading.onScroll(box, 1)
    box.scrollHeight = 140
    reading.onFrame(box, 1, "answer", true)
    expect(scrolled).toEqual([90])
    expect(box.stickyScroll).toBe(true)
  })

  test("a new answer gets a fresh hold after a hand scroll during the previous reveal", () => {
    const { box, scrolled } = atBottom()
    const reading = createReading(undefined, 2)
    reading.entered(box)
    reading.onFrame(box, 1, "first", true)
    expect(scrolled).toEqual([90])
    expect(reading.view().hold).toBe(true)

    reading.onScroll(box, 1)
    box.scrollHeight = 140
    box.scrollTop = 130
    reading.onFrame(box, 1, "first", true)
    expect(scrolled).toEqual([90])
    expect(box.stickyScroll).toBe(true)

    box.scrollHeight = 170
    box.scrollTop = 160
    reading.onFrame(box, 2, "second", true)
    expect(scrolled).toEqual([90, 160])
    expect(box.stickyScroll).toBe(false)
    expect(reading.view().hold).toBe(true)
  })

  test("asking from a parked reader brings the transcript to the end and holds the next answer", () => {
    const { box, scrolled } = probe({ scrollTop: 0 })
    const reading = createReading(undefined, 1)
    reading.entered(box)
    reading.onFrame(box, 1, "first", true)
    expect(scrolled).toEqual([])
    expect(reading.view().hold).toBe(false)

    box.scrollTo(90)
    reading.onScroll(box, 1)
    box.scrollHeight = 140
    box.scrollTop = 130
    reading.onFrame(box, 2, "second", true)
    expect(scrolled).toEqual([90, 130])
    expect(box.stickyScroll).toBe(false)
    expect(reading.view().hold).toBe(true)
  })

  test("a window opened late over a playing answer keeps the reader's place", () => {
    const { box, scrolled } = probe()
    const first = createReading(undefined, 3)
    first.entered(box)

    first.onAnswer(4, box)
    expect(first.view().newAnswers).toBe(1)

    box.scrollTo(90)
    first.onScroll(box, 4)
    expect(first.view().newAnswers).toBe(0)

    const place: Reading = { top: 30, height: 10, scrollHeight: 100 }
    const later = createReading(place, 4)
    later.entered(box)
    expect(scrolled).toEqual([90, 30])
    expect(later.view().place).toBeUndefined()

    later.onFrame(box, 4, "answer", true)
    expect(later.view().hold).toBe(false)
  })
})

describe("the desktop follow decision", () => {
  test("scrolls to the bottom only while following a grown transcript with no hold or restore", () => {
    expect(followDecision({ following: true, grew: true, hold: false, restore: false })).toBe(true)
    expect(followDecision({ following: false, grew: true, hold: false, restore: false })).toBe(false)
    expect(followDecision({ following: true, grew: false, hold: false, restore: false })).toBe(false)
    expect(followDecision({ following: true, grew: true, hold: true, restore: false })).toBe(false)
    expect(followDecision({ following: true, grew: true, hold: false, restore: true })).toBe(false)
  })
})

describe("the desktop reading frame", () => {
  test("a long answer held through reveal completion stays at the held position", () => {
    const view = desktop({ scrollHeight: 100, scrollTop: 90, questionTop: 90 })
    const reading = createReading(undefined, 1)
    reading.entered(view.box)
    let state = view.frame(reading, 1, true, 100, "answer", true)
    expect(reading.view().hold).toBe(true)
    expect(view.box.stickyScroll).toBe(false)

    view.grow(140)
    state = view.frame(reading, 1, state.following, state.height, "answer", true)
    expect(view.box.scrollTop).toBe(90)
    expect(reading.view().below).toBe(40)
    expect(state.following).toBe(false)

    state = view.frame(reading, 1, state.following, state.height, undefined, true)
    expect(view.box.scrollTop).toBe(90)
    expect(reading.view().hold).toBe(false)
    expect(view.box.stickyScroll).toBe(true)

    state = view.frame(reading, 1, state.following, state.height, undefined, true)
    expect(view.box.scrollTop).toBe(90)
    expect(view.scrolled).toEqual([])
  })

  test("a short answer keeps following the bottom through its reveal", () => {
    const view = desktop({ height: 100, scrollHeight: 120, scrollTop: 20, questionTop: 90 })
    const reading = createReading(undefined, 1)
    reading.entered(view.box)
    let state = view.frame(reading, 1, true, 120, "answer", true)
    expect(view.box.scrollTop).toBe(20)
    expect(reading.view().hold).toBe(true)

    view.grow(150)
    state = view.frame(reading, 1, state.following, state.height, "answer", true)
    expect(view.box.scrollTop).toBe(50)
    expect(state.following).toBe(true)

    view.grow(170)
    state = view.frame(reading, 1, state.following, state.height, undefined, true)
    expect(view.box.scrollTop).toBe(70)
    expect(reading.view().below).toBe(0)
  })

  test("a reader parked above stays put when a new answer grows the transcript", () => {
    const view = desktop({ height: 100, scrollHeight: 200, scrollTop: 0, questionTop: 190 })
    const reading = createReading(undefined, 2)
    reading.entered(view.box)
    let state = view.frame(reading, 2, false, 200, "answer", true)
    expect(view.box.scrollTop).toBe(0)
    expect(reading.view().hold).toBe(false)

    view.grow(260)
    state = view.frame(reading, 2, state.following, state.height, "answer", true)
    expect(view.box.scrollTop).toBe(0)
  })

  test("hand scrolling releases the hold for that answer", () => {
    const view = desktop({ height: 100, scrollHeight: 220, scrollTop: 120, questionTop: 120 })
    const reading = createReading(undefined, 1)
    reading.entered(view.box)
    let state = view.frame(reading, 1, true, 220, "answer", true)
    expect(reading.view().hold).toBe(true)

    view.scrollTo(40)
    reading.onScroll(view.box, 1)
    expect(reading.view().hold).toBe(false)
    view.grow(280)
    state = view.frame(reading, 1, view.atEnd(), state.height, "answer", true)
    expect(view.box.scrollTop).toBe(40)
    expect(view.box.stickyScroll).toBe(true)
  })

  test("a second answer that starts while the first is still revealing gets its own hold", () => {
    const view = desktop({ height: 100, scrollHeight: 220, scrollTop: 120, questionTop: 120 })
    const reading = createReading(undefined, 2)
    reading.entered(view.box)
    let state = view.frame(reading, 1, true, 220, "first", true)
    expect(reading.view().hold).toBe(true)
    expect(view.box.scrollTop).toBe(120)

    view.grow(260)
    state = view.frame(reading, 1, state.following, state.height, "first", true)
    expect(view.box.scrollTop).toBe(120)

    view.setQuestionTop(230)
    view.grow(400)
    state = view.frame(reading, 2, state.following, state.height, "second", true)
    expect(reading.view().hold).toBe(true)
    expect(view.box.scrollTop).toBe(230)
  })

  test("a hand scroll during the previous reveal does not stop the next answer holding", () => {
    const view = desktop({ height: 100, scrollHeight: 220, scrollTop: 120, questionTop: 120 })
    const reading = createReading(undefined, 2)
    reading.entered(view.box)
    let state = view.frame(reading, 1, true, 220, "first", true)
    expect(reading.view().hold).toBe(true)

    view.scrollTo(20)
    reading.onScroll(view.box, 1)
    expect(reading.view().hold).toBe(false)
    view.grow(260)
    state = view.frame(reading, 1, view.atEnd(), state.height, "first", true)
    expect(view.box.scrollTop).toBe(20)

    view.setQuestionTop(230)
    view.grow(400)
    state = view.frame(reading, 2, state.following, state.height, "second", true)
    expect(reading.view().hold).toBe(true)
    expect(view.box.scrollTop).toBe(230)
  })

  test("a fresh answer after a finished hold gets a fresh hold", () => {
    const view = desktop({ height: 100, scrollHeight: 220, scrollTop: 120, questionTop: 120 })
    const reading = createReading(undefined, 2)
    reading.entered(view.box)
    let state = view.frame(reading, 1, true, 220, "first", true)
    expect(reading.view().hold).toBe(true)

    state = view.frame(reading, 1, state.following, state.height, undefined, true)
    expect(reading.view().hold).toBe(false)
    view.scrollTo(120)
    reading.onScroll(view.box, 1)
    state = view.frame(reading, 1, view.atEnd(), state.height, undefined, true)

    view.setQuestionTop(220)
    view.grow(400)
    state = view.frame(reading, 2, state.following, state.height, "second", true)
    expect(reading.view().hold).toBe(true)
    expect(view.box.scrollTop).toBe(220)
  })
})

describe("the below and above notice", () => {
  test("an answer that lands above the reader is counted", () => {
    const { box } = probe({ scrollTop: 0 })
    const reading = createReading(undefined, 1)
    reading.entered(box)
    reading.onAnswer(3, box)
    expect(reading.view().newAnswers).toBe(2)
  })

  test("reaching the bottom clears the notice", () => {
    const { box } = probe({ scrollTop: 0 })
    const reading = createReading(undefined, 1)
    reading.entered(box)
    reading.onAnswer(3, box)
    expect(reading.view().newAnswers).toBe(2)

    box.scrollTo(90)
    reading.onScroll(box, 3)
    expect(reading.view().newAnswers).toBe(0)
  })

  test("a frame at the end clears the notice and advances what has been seen", () => {
    const { box } = probe({ scrollTop: 0 })
    const reading = createReading(undefined, 1)
    reading.entered(box)
    reading.onAnswer(3, box)
    expect(reading.view().newAnswers).toBe(2)

    box.scrollTo(90)
    reading.onFrame(box, 3, undefined, false)
    expect(reading.view().newAnswers).toBe(0)
    expect(reading.view().below).toBe(0)

    box.scrollTo(0)
    reading.onAnswer(4, box)
    expect(reading.view().newAnswers).toBe(1)
  })

  test("a frame above the end leaves the notice and its count alone", () => {
    const { box } = probe({ scrollTop: 0 })
    const reading = createReading(undefined, 1)
    reading.entered(box)
    reading.onAnswer(3, box)

    reading.onFrame(box, 3, undefined, false)
    expect(reading.view().newAnswers).toBe(2)
  })

  test("the counts describe the whole transcript", () => {
    const { box } = probe({ scrollTop: 30 })
    const reading = createReading(undefined, 1)
    reading.entered(box)
    expect(reading.view().above).toBe(30)
    expect(reading.view().below).toBe(60)
  })

  test("clearing the thread drops the notice and the saved place", () => {
    const { box } = probe({ scrollTop: 0 })
    const reading = createReading({ top: 4, height: 10, scrollHeight: 100 }, 3)
    reading.onAnswer(0, box)
    expect(reading.view().newAnswers).toBe(0)
    expect(reading.view().place).toBeUndefined()
  })

  test("an explicit clear drops the notice and the saved place", () => {
    const { box } = probe({ scrollTop: 0 })
    const reading = createReading({ top: 4, height: 10, scrollHeight: 100 }, 1)
    reading.onAnswer(3, box)
    expect(reading.view().newAnswers).toBe(2)
    reading.clear()
    expect(reading.view().newAnswers).toBe(0)
    expect(reading.view().place).toBeUndefined()
  })
})

describe("restoring the reading position", () => {
  const saved: Reading = { top: 20, height: 10, scrollHeight: 100 }

  test("a shorter transcript leaves the position for a later frame", () => {
    const { box, scrolled } = probe({ scrollHeight: 80 })
    const reading = createReading(saved, 1)
    reading.entered(box)
    expect(scrolled).toEqual([])
    expect(reading.view().place).toEqual(saved)
  })

  test("a saved top settles clamped when a shorter transcript repeats its height", () => {
    const { box, scrolled } = probe({ scrollHeight: 40 })
    const reading = createReading({ top: 80, height: 10, scrollHeight: 100 }, 1)
    reading.entered(box)
    expect(scrolled).toEqual([])
    expect(reading.view().place).toEqual({ top: 80, height: 10, scrollHeight: 100 })

    reading.onFrame(box, 1, undefined, false)
    expect(scrolled).toEqual([30])
    expect(reading.view().place).toBeUndefined()
  })

  test("a saved bottom settles to the clamped new bottom of a shorter transcript", () => {
    const { box, scrolled } = probe({ scrollHeight: 60 })
    const reading = createReading({ top: 90, height: 10, scrollHeight: 100 }, 1)
    reading.entered(box)
    expect(scrolled).toEqual([])

    reading.onFrame(box, 1, undefined, false)
    expect(scrolled).toEqual([50])
    expect(reading.view().place).toBeUndefined()
  })

  test("a saved top settles to the top when a fitting transcript is first measured", () => {
    const { box, scrolled } = probe({ height: 50, scrollHeight: 40 })
    const reading = createReading(saved, 1)
    reading.entered(box)
    expect(scrolled).toEqual([0])
    expect(reading.view().place).toBeUndefined()
  })

  test("a saved bottom settles to the top when a fitting transcript is first measured", () => {
    const { box, scrolled } = probe({ height: 50, scrollHeight: 40 })
    const reading = createReading({ top: 90, height: 10, scrollHeight: 100 }, 1)
    reading.entered(box)
    expect(scrolled).toEqual([0])
    expect(reading.view().place).toBeUndefined()
  })

  test("a zero measured height keeps the saved place waiting", () => {
    const { box, scrolled } = probe({ scrollHeight: 0 })
    const reading = createReading(saved, 1)
    reading.entered(box)
    reading.onFrame(box, 1, undefined, false)
    expect(scrolled).toEqual([])
    expect(reading.view().place).toEqual(saved)
  })

  test("a transcript still growing upward keeps waiting until its height repeats", () => {
    const { box, scrolled } = probe({ scrollHeight: 40 })
    const reading = createReading(saved, 1)
    reading.entered(box)
    box.scrollHeight = 60
    reading.onFrame(box, 1, undefined, false)
    expect(scrolled).toEqual([])
    expect(reading.view().place).toEqual(saved)

    reading.onFrame(box, 1, undefined, false)
    expect(scrolled).toEqual([20])
    expect(reading.view().place).toBeUndefined()
  })

  test("a taller transcript restores the saved top by the existing rule", () => {
    const { box, scrolled } = probe({ scrollHeight: 120 })
    const reading = createReading(saved, 1)
    reading.entered(box)
    expect(scrolled).toEqual([20])
    expect(reading.view().place).toBeUndefined()
  })

  test("a transcript as tall as the one left behind restores the place", () => {
    const { box, scrolled } = probe()
    const reading = createReading(saved, 1)
    reading.entered(box)
    expect(scrolled).toEqual([20])
    expect(reading.view().place).toBeUndefined()
  })

  test("a position at the bottom restores to the bottom", () => {
    const { box, scrolled } = probe()
    const reading = createReading({ top: 90, height: 10, scrollHeight: 100 }, 1)
    reading.entered(box)
    expect(scrolled).toEqual([100])
  })

  test("a zero-turn transcript keeps the saved place when the window opens", () => {
    const { box, scrolled } = probe()
    const reading = createReading(saved, 0)
    reading.onAnswer(0, box)
    expect(reading.view().place).toEqual(saved)
    reading.entered(box)
    expect(scrolled).toEqual([20])
    expect(reading.view().place).toBeUndefined()
  })

  test("a zero-turn transcript shorter than the saved place restores it on a later frame", () => {
    const { box, scrolled } = probe({ scrollHeight: 80 })
    const reading = createReading(saved, 0)
    reading.onAnswer(0, box)
    reading.entered(box)
    expect(scrolled).toEqual([])
    expect(reading.view().place).toEqual(saved)

    box.scrollHeight = 100
    reading.onFrame(box, 0, undefined, false)
    expect(scrolled).toEqual([20])
    expect(reading.view().place).toBeUndefined()
  })
})

describe("reading view equality", () => {
  const place: Reading = { top: 20, height: 10, scrollHeight: 100 }
  const base = {
    above: 2,
    below: 3,
    newAnswers: 1,
    hold: true,
    place,
  }

  test("views with the same measurements and saved place are equal", () => {
    expect(sameReadingView(base, { ...base })).toBe(true)
  })

  test("each measurement takes part in the comparison", () => {
    expect(sameReadingView(base, { ...base, above: 9 })).toBe(false)
    expect(sameReadingView(base, { ...base, below: 9 })).toBe(false)
    expect(sameReadingView(base, { ...base, newAnswers: 9 })).toBe(false)
    expect(sameReadingView(base, { ...base, hold: false })).toBe(false)
    expect(sameReadingView(base, { ...base, place: { ...place, top: 21 } })).toBe(false)
    expect(sameReadingView(base, { ...base, place: undefined })).toBe(false)
  })

  test("saved places compare by value", () => {
    expect(sameReading(place, { ...place })).toBe(true)
    expect(sameReading(undefined, undefined)).toBe(true)
    expect(sameReading(place, undefined)).toBe(false)
    expect(sameReading(place, { ...place, height: 11 })).toBe(false)
    expect(sameReading(place, { ...place, scrollHeight: 101 })).toBe(false)
    expect(sameReadingView(base, { ...base, place: { ...place } })).toBe(true)
  })
})
