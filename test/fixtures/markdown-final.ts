import { deepStrictEqual, ok } from "node:assert/strict"
import { MarkdownRenderable, SyntaxStyle, type BaseRenderable } from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"
import { render } from "@opentui/solid"
import { createComponent, createComputed, createRoot, createSignal } from "solid-js"
import { createAnswerReveal } from "../../src/dialog.ts"
import type { Timer } from "../../src/playback.ts"
import { Turn } from "../../src/terminal-turn.tsx"

const descendants = (node: BaseRenderable): BaseRenderable[] => [
  node,
  ...node.getChildren().flatMap(descendants),
]

const theme = {
  hue: { interactive: { 200: "#7dcfff" } },
  text: { base: "#ffffff", muted: "#808080" },
  markdown: { text: "#ffffff" },
} as unknown as Parameters<typeof Turn>[0]["theme"]

const HTML = "Intro paragraph.\n\n<div>raw <b>html</b></div>"
const SETEXT = "Setext heading\n=============="
const UNCLOSED = "This has **unclosed emphasis"

const setup = await createTestRenderer({ width: 60, height: 20 })
try {
  const syntax = SyntaxStyle.fromStyles({ default: { fg: "#ffffff" } }, setup.renderer.nativeScene)
  const [answer, setAnswer] = createSignal(HTML)
  const [streaming, setStreaming] = createSignal(false)
  await render(
    () =>
      createComponent(Turn, {
        question: "What changed?",
        answer,
        streaming,
        copy: () => {},
        selecting: () => false,
        theme,
        syntax,
      }),
    setup.renderer,
  )
  await setup.flush()

  const markdown = descendants(setup.renderer.root).find(
    (node): node is MarkdownRenderable => node instanceof MarkdownRenderable,
  )
  ok(markdown)
  const frame = () => setup.captureCharFrame()
  const kinds = () => markdown.blocks.map((block) => block.kind)
  const show = async (nextAnswer: string, nextStreaming: boolean) => {
    setAnswer(nextAnswer)
    setStreaming(nextStreaming)
    await setup.flush()
  }

  await show(HTML, false)
  ok(frame().includes("<div>raw <b>html</b></div>"))

  await show(SETEXT, false)
  deepStrictEqual(kinds(), ["heading"])
  ok(frame().includes("Setext heading"))

  await show(UNCLOSED, false)
  ok(frame().includes("**unclosed emphasis"))

  await show(SETEXT, true)
  deepStrictEqual(kinds(), ["paragraph"])
  await show(SETEXT, false)
  deepStrictEqual(kinds(), ["heading"])

  await show(HTML, true)
  ok(!frame().includes("<div>raw <b>html</b></div>"))
  await show(HTML, false)
  ok(frame().includes("<div>raw <b>html</b></div>"))

  await show(UNCLOSED, true)
  ok(!frame().includes("**unclosed emphasis"))
  await show(UNCLOSED, false)
  ok(frame().includes("**unclosed emphasis"))
} finally {
  const cleanup = setup as unknown as { dispose?: () => Promise<void> }
  if (cleanup.dispose) await cleanup.dispose()
  else setup.renderer.destroy()
}

{
  let task: (() => void) | undefined
  const timer: Timer = {
    every(_ms, tick) {
      task = tick
      return () => {
        task = undefined
      }
    },
  }
  const current = {
    turns: [
      { turn: { question: "first", answer: "older answer  " }, spokenAt: 0 },
      { turn: { question: "second", answer: "abc" }, spokenAt: 0 },
    ],
    asked: [],
    pending: [],
    active: undefined,
    paused: false,
    failure: undefined,
    draft: "",
    place: undefined,
  }
  const reveal = createAnswerReveal("markdown-final-streaming", () => current, timer)
  const texts: string[] = []
  const olderTexts: string[] = []
  const streaming: boolean[] = []
  createRoot((dispose) => {
    createComputed(() => {
      texts.push(reveal.answerText(1))
      olderTexts.push(reveal.answerText(0))
      streaming.push(reveal.answerStreaming(1))
      streaming.push(reveal.answerStreaming(0))
    })
    task?.()
    task?.()
    dispose()
  })
  reveal.playback.stop()
  deepStrictEqual(texts, ["a", "ab", "abc"])
  deepStrictEqual(olderTexts, ["older answer", "older answer", "older answer"])
  deepStrictEqual(streaming, [true, false, true, false, false, false])
}
