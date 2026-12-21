import { expect, test } from "bun:test"
import { threadCopy } from "../src/copy.ts"

test("the whole side thread copies as question and answer pairs", () => {
  expect(
    threadCopy([
      { question: "first", answer: "one" },
      { question: "second", answer: "two" },
    ]),
  ).toBe("Q: first\n\nA: one\n\nQ: second\n\nA: two")
})

test("an empty thread copies as an empty string", () => {
  expect(threadCopy([])).toBe("")
})
