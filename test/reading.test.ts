import { describe, expect, test } from "bun:test"
import { createReading, sameReading, sameReadingView } from "../src/reading.ts"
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
