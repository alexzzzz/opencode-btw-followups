import { deepStrictEqual, ok } from "node:assert/strict"
import { MarkdownRenderable, SyntaxStyle, type BaseRenderable, type Renderable } from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"
import { render } from "@opentui/solid"
import { createComponent } from "solid-js"
import { RAIL } from "../../src/rail.ts"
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

const setup = await createTestRenderer({ width: 60, height: 20 })
try {
  const syntax = SyntaxStyle.fromStyles({ default: { fg: "#ffffff" } }, setup.renderer.nativeScene)
  const copied: string[] = []
  await render(
    () =>
      createComponent(Turn, {
        question: "What changed?",
        answer: () =>
          "First **block**.\n\nSetext heading\n==============\n\n- [x] done\n- [ ] todo\n\n<div>raw <b>html</b></div>",
        streaming: () => false,
        copy: (text) => copied.push(text),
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
  const legacy = markdown as unknown as {
    readonly _blockStates?: readonly {
      readonly renderable?: Renderable
      readonly token?: { readonly type?: string }
    }[]
  }
  const states = legacy._blockStates ?? []
  const expected = [
    "First block.",
    "Setext heading",
    "- [x] done\n- [ ] todo",
    "<div>raw <b>html</b></div>",
  ]
  const kinds = ["paragraph", "heading", "list", "html"]
  const frame = setup.captureCharFrame()
  ok(frame.includes("<div>raw <b>html</b></div>"))
  ok(frame.includes("Setext heading"))
  const rails = () => setup.captureCharFrame().split(RAIL).length - 1
  const base = rails()
  for (const index of expected.keys()) {
    const renderable = states[index]?.renderable
    ok(renderable)
    const token = states[index]?.token
    if (token) deepStrictEqual({ index, kind: token.type }, { index, kind: kinds[index] })
    deepStrictEqual({ index, railBefore: rails() === base }, { index, railBefore: true })
    await setup.mockMouse.moveTo(renderable.x + 2, renderable.y)
    await setup.flush()
    deepStrictEqual(
      { index, railAdded: rails() === base + renderable.height },
      { index, railAdded: true },
    )
    await setup.mockMouse.click(renderable.x + 2, renderable.y)
    await setup.flush()
    await setup.mockMouse.moveTo(0, setup.renderer.height - 1)
    await setup.flush()
    deepStrictEqual({ index, railCleared: rails() === base }, { index, railCleared: true })
  }
  deepStrictEqual(copied, expected)
} finally {
  const cleanup = setup as unknown as { dispose?: () => Promise<void> }
  if (cleanup.dispose) await cleanup.dispose()
  else setup.renderer.destroy()
}
