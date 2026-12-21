import { describe, expect, test } from "bun:test"
import {
  canClearThread,
  dialogMode,
  dialogPlaceholder,
  retryAvailable,
} from "../src/dialog.ts"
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
